// Runs a native method and the JavaScript its Groovy becomes against the same mock browser, and says where they part.
// It needs an empty JavaScript world to run them in: compare.js makes one in Node, compare.browser.js in a page.

import { parse } from 'acorn'
import { DROPS_RESULT, HOLDS, LOCATION, PRESENT, RETURNS, RUNS_NOW, STRING_ONLY } from './api.js'
import { parseMethod } from './convert.js'
import { analyse, walk } from './scope.js'
import { edit } from './source.js'
import { usesOf } from './uses.js'
import { world } from './world.js'

export const ACCEPTED = {
  undefined: 'null where JavaScript gives undefined',
  digits: 'numbers differ after about 15 digits',
  throws: 'JavaScript throws on null where Groovy carries on',
  message: 'an error on null that is caught has other words'
}

const FEWEST = 40, MOST = 240   // runs per method: it stops between the two once every statement was reached
const ROUNDS = 1e5   // of all loops in one run together: a method that needs more does not end

const undefinedAsNull = s => s.replaceAll('\uE001', '').replace(/\bundefined\b/g, 'null')   // in text too: 'id undefined' is 'id null'
const sameWords = s => s.replaceAll('\uE002', '')
const roundDigits = s => s.replace(/-?\d+\.\d+(?:e[-+]?\d+)?/g, x => String(Number(Number(x).toPrecision(13))))
const clean = s => s?.replace(/[\uE001\uE002]/g, '')

// The accepted differences, alone and together, fewest first.
const SOME = [['undefined'], ['digits'], ['message'], ['undefined', 'digits'], ['undefined', 'message'], ['digits', 'message'], ['undefined', 'digits', 'message']]
  .map(names => ({ names, f: s => names.reduce((x, n) => ({ undefined: undefinedAsNull, digits: roundDigits, message: sameWords })[n](x), s) }))

/** How two logs differ: null when they do not. */
export function difference(a, b) {
  if (b.ended === 'never') return { step: b.log.length + 1, was: clean(a.log[b.log.length]) ?? '(nothing more)', is: 'never ends' }   // carrying on where JavaScript throws is accepted, but not this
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

/**
 * `js` with `$loop()` in every round of a loop, and `$at(n)` before each statement that `number` gives an n.
 * What a statement runs at once, the `var` of a for and what a label names, is marked with it.
 */
export function marked(js, number) {
  const ends = [], starts = []
  const counts = n => /(Statement|Declaration)$/.test(n.type) && !/^(Block|Empty|Function)/.test(n.type)
  const mark = n => {
    const i = counts(n) ? number(n) : undefined, first = n.type === 'LabeledStatement' ? n.body : n.init ?? n.left
    return (i === undefined ? '' : `$at(${i});`) + (first && counts(first) ? mark(first) : '')
  }
  walk(parse(js, { ecmaVersion: 'latest', allowReturnOutsideFunction: true }), n => {
    const list = n.type === 'SwitchCase' ? n.consequent : /^(Program|BlockStatement|StaticBlock)$/.test(n.type) ? n.body : []
    for (const s of list) { const m = mark(s); if (m) starts.push(s.directive ? [s.end, s.end, ';' + m] : [s.start, s.start, m]) }
    const loops = /^(For|While|DoWhile)/.test(n.type)
    for (const s of loops ? [n.body] : n.type === 'IfStatement' ? [n.consequent, n.alternate].filter(Boolean) : []) {
      const round = loops ? '$loop();' : ''
      if (s.type !== 'BlockStatement') { starts.push([s.start, s.start, '{' + round + mark(s)]); ends.push([s.end, s.end, '}']) } else if (round) starts.push([s.start + 1, s.start + 1, round])
    }
  })
  return edit(js, [...ends, ...starts])   // where one statement ends and the next starts, the end comes first
}

let mock

/** For a promise that was rejected and that nobody looked at. */
export const lost = e => mock?.lost(e)

/**
 * Compares the two versions in `job`, see compare.js. `run` evaluates a script in the empty world and gives its value,
 * `tick` waits until every promise that can go on has done so.
 */
export async function check(job, { run, tick }) {
  const { fn } = parseMethod(job), { keys, facts } = usesOf(fn), names = new Set()
  walk(fn, n => {
    if (n.type === 'MemberExpression' && !n.computed) names.add(n.property.name)
    if (n.type === 'Literal' && typeof n.value === 'string') names.add(n.value)
  })
  run(job.runtime)
  const own = new Set(run('Object.getOwnPropertyNames(globalThis)').filter(n => n !== 'console')), classes = Object.keys(job.classes)
  const program = js => run(`(function($at, $loop){${js}\nreturn { ${classes.join(', ')} } })`)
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

  const statements = [], left = new Set(), from = job.original.indexOf(job.body), to = from + job.body.length
  const original = marked(job.original, n => { if (n.start >= from && n.end <= to) { left.add(statements.length); return statements.push(n) - 1 } })
  const versions = [program(original), program(marked(job.converted, () => undefined))]
  mock = run(`(${world})`)({ keys, facts, names: [...names], returns: RETURNS, holds: HOLDS, inLocation: LOCATION, runsNow: RUNS_NOW, stringOnly: STRING_ONLY, present: PRESENT, tick, limit: 2000 })
  const keep = new Set(run('Object.keys(globalThis)'))
  const plan = { name: job.name, owner: job.owner, isStatic: job.isStatic, params: job.params, statics, instance: [...instance], globals: [...globals].filter(n => n !== 'globalThis'), keep, drops: DROPS_RESULT }
  const once = (version, trial, rounds) => mock.run(trial, () => version(i => left.delete(i), mock.round), plan, rounds)

  const accepted = new Set(), answer = { status: 'same', accepted: [], runs: 0, statements: statements.length }
  let endless = 0
  for (let trial = job.only ?? 0; trial < (job.only === undefined ? MOST : job.only + 1); trial++) {
    const a = await once(versions[0], trial, ROUNDS)
    if (a.ended === 'never') { if (++endless > 4) break; continue }
    const b = await once(versions[1], trial, 4 * ROUNDS)
    answer.runs++
    if (a.ended === 'limit' && b.ended === 'limit') { a.log.length = b.log.length = Math.min(a.log.length, b.log.length) - 1; a.ended = b.ended = false }
    const d = difference(a, b)
    if (d?.accepted) { d.accepted.forEach(x => accepted.add(x)); answer.example ??= {}; for (const x of d.accepted) answer.example[x] ??= example(a, b) }
    else if (d) { answer.status = 'different'; answer.first = { run: trial, ...d }; break }
    if (trial % 20 === 19 && trial + 1 >= FEWEST && !left.size) break
  }
  if (!answer.runs) Object.assign(answer, { status: 'untested', why: 'it does not end in the mock browser' })
  if (answer.status === 'same' && accepted.size) answer.status = 'listed'
  answer.accepted = [...accepted]
  answer.reached = statements.length - left.size
  answer.missed = [...left].slice(0, 8).map(i => job.original.slice(statements[i].start, statements[i].end).split('\n')[0].trim().slice(0, 100))
  return answer
}

const example = (a, b) => { const i = a.log.findIndex((x, i) => x !== b.log[i]); return { was: clean(a.log[i])?.slice(0, 300), is: clean(b.log[i])?.slice(0, 300) } }
