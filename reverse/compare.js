// The comparison in Node: each method has a worker thread to itself, so that one that never ends can be stopped, and a
// context of its own. See check.js.

import { availableParallelism } from 'node:os'
import vm from 'node:vm'
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { check, lost } from './check.js'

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

if (!isMainThread && parentPort) {
  process.on('unhandledRejection', lost)
  parentPort.on('message', async job => {
    const context = vm.createContext({})
    let answer
    try { answer = await check(job, { run: code => vm.runInContext(code, context), tick: () => new Promise(r => setImmediate(r)) }) }
    catch (e) { answer = { status: 'untested', why: 'the comparison failed: ' + (e.stack ?? e) } }
    parentPort.postMessage(answer)
  })
}
