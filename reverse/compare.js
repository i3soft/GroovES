// Runs a native method and the JavaScript its Groovy becomes against the same mock browser, and says where they part.
// Each method has a worker thread to itself, so that one that never ends can be stopped.

import { Session } from 'node:inspector/promises'
import { availableParallelism } from 'node:os'
import vm from 'node:vm'
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { parse } from 'acorn'
import { DROPS_RESULT, HOLDS, LOCATION, PRESENT, RETURNS, RUNS_NOW, STRING_ONLY } from './api.js'
import { analyse, walk } from './scope.js'
import { usesOf } from './uses.js'
import { parseMethod } from './convert.js'
import { world } from './world.js'

export const ACCEPTED = {
  undefined: 'null where JavaScript gives undefined',
  digits: 'numbers differ after about 15 digits',
  throws: 'JavaScript throws on null where Groovy carries on',
  message: 'an error on null that is caught has other words'
}

const FEWEST = 40, MOST = 240   // runs per method: it stops between the two once every statement was reached

// ---- the main thread ----

const idle = [], waiting = []
let workers = 0

function next() {
  if (!waiting.length) return
  let worker = idle.pop()
  if (!worker) {
    if (workers >= Math.max(1, Math.min(8, availableParallelism() - 1))) return
    workers++
    worker = new Worker(new URL(import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 1024 } })
  }
  const { job, resolve } = waiting.shift()
  worker.ref()
  const done = (answer, reuse) => {
    clearTimeout(timer)
    worker.off('message', message).off('error', error)
    if (reuse) { worker.unref(); idle.push(worker) } else { workers--; worker.terminate() }
    resolve(answer)
    next()
  }
  const timer = setTimeout(() => done({ status: 'untested', why: 'it did not end within 60 seconds' }), 60_000)
  const message = m => done(m, true), error = e => done({ status: 'untested', why: String(e.message ?? e) })
  worker.on('message', message).on('error', error)
  worker.postMessage(job)
}

/**
 * job: { runtime, original, converted, name, owner, isStatic, params, body, classes }
 * Answers { status: 'same' | 'listed' | 'different' | 'untested', accepted: [keys of ACCEPTED], first, runs, reached, statements, missed }.
 */
export const compare = job => new Promise(resolve => { waiting.push({ job, resolve }); next() })

// ---- the worker ----

const undefinedAsNull = s => s.replaceAll('\uE001', '').replace(/\bundefined\b/g, 'null')   // in text too: 'id undefined' is 'id null'
const sameWords = s => s.replaceAll('\uE002', '')
const roundDigits = s => s.replace(/-?\d+\.\d+(?:e[-+]?\d+)?/g, x => String(Number(Number(x).toPrecision(13))))
const clean = s => s?.replace(/[\uE001\uE002]/g, '')

// The accepted differences, alone and together, fewest first.
const SOME = [['undefined'], ['digits'], ['message'], ['undefined', 'digits'], ['undefined', 'message'], ['digits', 'message'], ['undefined', 'digits', 'message']]
  .map(names => ({ names, f: s => names.reduce((x, n) => ({ undefined: undefinedAsNull, digits: roundDigits, message: sameWords })[n](x), s) }))

/** How two logs differ: null when they do not. */
export function difference(a, b) {
  const equal = (f, n = Infinity) => (n === Infinity ? a.log.length === b.log.length : b.log.length >= n) && a.log.slice(0, n).every((x, i) => x === b.log[i] || f(x) === f(b.log[i]))
  if (a.ended === b.ended || (a.ended !== 'error' && b.ended !== 'error')) {
    if (equal(x => x)) return null
    for (const some of SOME) if (equal(some.f)) return { accepted: some.names }
  }
  if (a.ended === 'error') {
    const upTo = a.log.length - 1
    if (equal(x => x, upTo)) return { accepted: ['throws'] }
    for (const some of SOME) if (equal(some.f, upTo)) return { accepted: ['throws', ...some.names] }
  }
  const loose = x => x === undefined ? x : SOME.at(-1).f(x)
  let i = 0
  while (i < a.log.length && loose(a.log[i]) === loose(b.log[i])) i++
  return { step: i + 1, was: clean(a.log[i]) ?? '(nothing more)', is: clean(b.log[i]) ?? '(nothing more)' }
}

let mock

async function work(job) {
  const { fn } = parseMethod(job), { keys, facts } = usesOf(fn), names = new Set(), literals = new Set()
  walk(fn, n => {
    if (n.type === 'MemberExpression' && !n.computed) names.add(n.property.name)
    if (n.type === 'Literal' && typeof n.value === 'string') { names.add(n.value); literals.add(n.value) }
  })
  const context = vm.createContext({}), run = (code, filename) => vm.runInContext(code, context, { filename })
  run(job.runtime, 'runtime.js')
  const own = new Set(run('Object.getOwnPropertyNames(globalThis)').filter(n => n !== 'console')), classes = Object.keys(job.classes)
  const program = (js, file) => run(`(function(){${js}\nreturn { ${classes.join(', ')} } })`, file)
  const free = js => { const f = parse(`function _(){${js}\n}`, { ecmaVersion: 'latest' }).body[0]; return analyse(f).globals }
  const globals = new Set([...free(job.original), ...free(job.converted)])
  for (const n of [...own, ...classes, 'undefined', 'NaN', 'Infinity', 'arguments', 'D$']) globals.delete(n)
  for (const n of ['window', 'self', 'top', 'parent']) if (run(`typeof ${n}`) === 'undefined' && facts[keys['g:' + n]]) globals.add(n)
  // window.x and globalThis.x are globals too
  for (const u of ['g:window', 'g:globalThis', 'g:self'].map(k => facts[keys[k]]).filter(Boolean)) for (const p of u.props) if (!own.has(p) && !classes.includes(p) && p !== 'D$') {
    globals.add(p)
    if (keys['.' + p] && !keys['g:' + p]) keys['g:' + p] = keys['.' + p]
  }

  const statics = {}, instance = new Map()
  for (const [c, members] of Object.entries(job.classes)) {
    const wanted = facts[keys['g:' + c]]?.props ?? []
    statics[c] = members.filter(m => m.isStatic).map(m => [m.name, m.isMethod])
    wanted.forEach(p => { if (!statics[c].some(m => m[0] === p)) statics[c].push([p, !!facts[keys['.' + p]]?.called]) })
  }
  const mine = facts[keys.this]?.props ?? []
  if (!job.isStatic) {
    job.classes[job.owner].filter(m => !m.isStatic).forEach(m => instance.set(m.name, m.isMethod))
    mine.forEach(p => { if (!instance.has(p)) instance.set(p, !!facts[keys['.' + p]]?.called) })
  } else mine.forEach(p => { if (!statics[job.owner].some(m => m[0] === p)) statics[job.owner].push([p, !!facts[keys['.' + p]]?.called]) })

  const make = run(`(${world})`, 'world.js')
  const versions = [program(job.original, 'original.js'), program(job.converted, 'converted.js')]
  mock = make({ keys, facts, names: [...names], returns: RETURNS, holds: HOLDS, inLocation: LOCATION, runsNow: RUNS_NOW, stringOnly: STRING_ONLY, present: PRESENT, tick: () => new Promise(r => setImmediate(r)), limit: 2000 })
  context.$go = null
  const keep = new Set(run('Object.keys(globalThis)'))
  const plan = { name: job.name, owner: job.owner, isStatic: job.isStatic, params: job.params, statics, instance: [...instance], globals: [...globals].filter(n => n !== 'globalThis'), keep, drops: DROPS_RESULT }

  // Only the synchronous part can hang; a loop over promises ends at the limit on the log.
  const start = new vm.Script('$go()')
  const once = (classesOf, trial, timeout = 1500) => { context.$go = () => mock.run(trial, classesOf, plan); return start.runInContext(context, { timeout }) }

  const session = new Session()
  session.connect()
  await session.post('Profiler.enable')
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true })
  const statements = [], offset = job.original.indexOf(job.body) - fn.body.start - 1 + `(function(){`.length
  walk(fn.body, n => { if (/(Statement|Declaration)$/.test(n.type) && !/^(Block|Empty|Function)/.test(n.type)) statements.push(n) })
  const missed = async () => {
    const { result } = await session.post('Profiler.takePreciseCoverage')
    const seen = missed.seen ??= new Set(statements)   // counts start again at each call
    const script = result.find(s => s.url === 'original.js')
    if (!script) return seen
    for (const s of [...seen]) {
      let best = null
      for (const f of script.functions) for (const r of f.ranges) if (r.startOffset <= s.start + offset && r.endOffset > s.start + offset && (!best || r.endOffset - r.startOffset <= best.endOffset - best.startOffset)) best = r
      if (best?.count) seen.delete(s)
    }
    return seen
  }

  const accepted = new Set(), answer = { status: 'same', accepted: [], runs: 0, statements: statements.length }
  let hung = 0
  for (let trial = job.only ?? 0; trial < (job.only === undefined ? MOST : job.only + 1); trial++) {
    let a, b
    try { a = await once(versions[0], trial) } catch (e) { if (e.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw e; if (++hung > 4) break; continue }
    try { b = await once(versions[1], trial, a.ended === 'error' ? 1500 : 15_000) } catch (e) { if (e.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw e; b = { log: [...mock.soFar(), 'never ends'], ended: false } }
    answer.runs++
    if (a.ended === 'limit' && b.ended === 'limit') { a.log.length = b.log.length = Math.min(a.log.length, b.log.length) - 1; a.ended = b.ended = false }
    const d = difference(a, b)
    if (d?.accepted) { d.accepted.forEach(x => accepted.add(x)); answer.example ??= {}; for (const x of d.accepted) answer.example[x] ??= example(a, b) }
    else if (d) { answer.status = 'different'; answer.first = { run: trial, ...d }; break }
    if (trial % 20 === 19 && trial + 1 >= FEWEST && !(await missed()).size) break
  }
  const left = await missed()
  await session.post('Profiler.disable')
  session.disconnect()
  if (!answer.runs) Object.assign(answer, { status: 'untested', why: 'it does not end in the mock browser' })
  if (answer.status === 'same' && accepted.size) answer.status = 'listed'
  answer.accepted = [...accepted]
  answer.reached = statements.length - left.size
  answer.missed = [...left].map(s => { const text = job.body.slice(s.start - fn.body.start - 1, s.end - fn.body.start - 1); return text.split('\n')[0].trim().slice(0, 100) }).slice(0, 8)
  return answer
}

const example = (a, b) => { const i = a.log.findIndex((x, i) => x !== b.log[i]); return { was: clean(a.log[i])?.slice(0, 300), is: clean(b.log[i])?.slice(0, 300) } }

if (!isMainThread && parentPort) {
  process.on('unhandledRejection', e => mock?.lost(e))
  parentPort.on('message', async job => {
    let answer
    const started = Date.now()
    try { answer = await work(job) } catch (e) { answer = { status: 'untested', why: 'the comparison failed: ' + (e.stack ?? e) } }
    parentPort.postMessage({ ...answer, ms: Date.now() - started })
  })
}
