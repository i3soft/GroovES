// The worker of one comparison in a page, see compare.browser.js. It keeps what it needs of the browser, and then takes
// away all that is not JavaScript itself: `typeof document` has to say what it says in Node, and nothing may answer but the mock.

import { check, lost } from './check.js'

/* global LANGUAGE: the names an empty context has, put in by build.js */

const send = postMessage.bind(globalThis), { port1, port2 } = new MessageChannel(), ticks = []
port1.onmessage = () => ticks.shift()()
const turn = () => new Promise(r => { ticks.push(r); port2.postMessage(0) })   // no timer: those wait 4 ms
const tick = async () => { await turn(); await turn() }   // a page hears of a rejected promise one turn later than Node

addEventListener('unhandledrejection', e => { e.preventDefault(); lost(e.reason) })
addEventListener('message', async ({ data }) => {
  let answer
  try { answer = await check(data, { run: globalThis.eval, tick }) } catch (e) { answer = { status: 'untested', why: 'the comparison failed: ' + (e.stack ?? e) } }
  send(answer)
})

const language = new Set(LANGUAGE)
for (let o = globalThis; o !== Object.prototype; o = Object.getPrototypeOf(o)) for (const name of Object.getOwnPropertyNames(o)) if (!language.has(name) && name !== 'constructor') Reflect.deleteProperty(o, name)
