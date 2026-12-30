// The comparison in a page. The methods are somebody's code, so they run in a frame that may run scripts and nothing else:
// it has no address, so no cookies and no session of the page, and it may not load or send anything. In it every
// comparison has a worker of its own, which can be stopped and is the empty world check.js asks for.

/* global WORKER: realm.browser.js as text, put in by build.js */

const RULES = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:"

function host() {
  const waiting = [], most = Math.max(1, Math.min(8, navigator.hardwareConcurrency - 1))
  let url, busy = 0
  const next = () => {
    if (!waiting.length || busy >= most) return
    busy++
    const { id, job } = waiting.shift(), worker = new Worker(url)
    const done = answer => { clearTimeout(timer); worker.terminate(); busy--; parent.postMessage({ id, answer }, '*'); next() }
    const timer = setTimeout(() => done({ status: 'untested', why: 'it did not end within 60 seconds' }), 60_000)
    worker.onmessage = e => done(e.data)
    worker.onerror = e => done({ status: 'untested', why: 'the comparison failed: ' + e.message })
    worker.postMessage(job)
  }
  addEventListener('message', e => {
    if (e.source !== parent) return
    if (e.data.code) url = URL.createObjectURL(new Blob([e.data.code], { type: 'text/javascript' }))
    else { waiting.push(e.data); next() }
  })
}

let frame, asked = 0
const answers = new Map()

const start = () => frame ??= new Promise(ready => {
  const element = document.createElement('iframe')
  element.hidden = true
  element.setAttribute('sandbox', 'allow-scripts')
  element.srcdoc = `<meta http-equiv="Content-Security-Policy" content="${RULES}"><script>(${host})()</script>`
  addEventListener('message', e => {
    if (e.source !== element.contentWindow) return
    answers.get(e.data.id)?.(e.data.answer)
    answers.delete(e.data.id)
  })
  element.onload = () => { element.contentWindow.postMessage({ code: WORKER }, '*'); ready(element.contentWindow) }
  document.body.append(element)
})

/** As in compare.js. */
export const compare = async job => {
  const to = await start(), id = ++asked
  return new Promise(resolve => { answers.set(id, resolve); to.postMessage({ id, job }, '*') })
}
