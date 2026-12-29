// In a real browser the converter gives what it gives in Node, and the methods it runs there reach nothing of the page.

import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { reverse } from '../index.js'
import { ask } from '../java.js'

const SOURCE = `class Page {
    def count = 0

    @GsNative
    static label(user, tags) {/*
        var name = (user && user.name) || 'nobody';
        if (/^\\d+$/.test(name)) return null;
        var shown = tags.filter(function (t) { return t && t !== 'draft'; }).map(function (t) { return t.toUpperCase(); });
        return name.replace(/\\s+/g, ' ') + ': ' + shown.join(', ');
    */}

    @GsNative
    def load(url, done) {/*
        var self = this, el = document.getElementById('x');
        fetch(url).then(function (r) { return r.json(); }).then(function (d) { self.count = d.items.length; done(d); }).catch(function (e) { done(null); });
        for (var i = 0; i < 3; i++) setTimeout(function () { if (el) el.focus(); }, i);
        switch (url) { case 'a': el.hidden = true; break; default: window.lastUrl = url }
    */}

    @GsNative
    static last(n) {/* while (n.next) n = n.next; return n */}

    @GsNative
    static endless(n) {/* while (n.id !== 'x') n = n.next; return n */}

    @GsNative
    static lost(api) {/* api.on(function (e) { if (!e.off) alert(e.id) }); api.ready().then(function () { if (api.now.id.length) alert('ready') }) */}

    @GsNative
    static later(cb) {/* new Promise(function (ok) { ok(cb.a.b) }); return typeof document + typeof XMLHttpRequest */}
}
`

describe('in a browser', { skip: !process.env.CHROME && !existsSync('/usr/bin/google-chrome') && 'set CHROME to the path of Chrome or Chromium' }, () => {
  let browser, page, server
  const seen = []

  before(async () => {
    server = createServer((q, a) => { seen.push(q.url); a.setHeader('set-cookie', 'session=secret').setHeader('content-type', 'text/html').end('<!doctype html><body>') }).listen(0)
    browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
    page = await browser.newPage()
    page.on('pageerror', e => assert.fail(e))
    await page.exposeFunction('ask', ask)
    await page.goto(`http://localhost:${server.address().port}/`)
    await page.addScriptTag({ path: fileURLToPath(new URL('../dist/grooves-reverse.js', import.meta.url)) })
    await page.evaluate(() => groovesReverse.useServer(ask))
  })
  after(async () => { await browser?.close(); server?.close(); setTimeout(() => process.exit(process.exitCode), 500).unref() })

  const inPage = text => page.evaluate(async text => { const { methods, text: made } = await groovesReverse.reverse(text); return { text: made, methods } }, text)

  it('gives what it gives in Node', async () => {
    const here = await reverse(SOURCE), there = await inPage(SOURCE)
    assert.equal(there.text, here.text)
    assert.deepEqual(there.methods, JSON.parse(JSON.stringify(here.methods)))
    assert.deepEqual(here.methods.map(m => m.status), ['listed', 'listed', 'listed', 'native', 'listed', 'listed'])
  })

  // `Function` gets a method out of the mock, to the world it really runs in.
  const escaping = code => `class Page {\n    @GsNative\n    static m(a) {/* ${code} */}\n}`

  it('runs a method where nothing of the browser is left', async () => {
    const names = ['fetch', 'XMLHttpRequest', 'WebSocket', 'importScripts', 'indexedDB', 'caches', 'navigator', 'location', 'postMessage', 'Worker']
    const [m] = (await inPage(escaping(`var g = Function('return this')(); if (${JSON.stringify(names)}.some(function (n) { return g[n] !== undefined })) for (;;) ; return 1`))).methods
    assert.equal(m.status, 'same', m.why)
  })

  it('runs a method where it can load and send nothing', async () => {
    seen.length = 0
    // What is never reached makes it run longest: a worker that ends at once has not loaded anything yet.
    const source = escaping(`if (false) alert(1); for (var i = 0; i < 90000; i++) { } return new Promise(function (ok) { Function("import('http://localhost:${server.address().port}/stolen').then(String, String)")(); setTimeout(ok, 1) })`)
    for (let i = 0; i < 5; i++) assert.equal((await inPage(source)).methods[0].status, 'same')
    await page.waitForTimeout(500)
    assert.deepEqual(seen.filter(x => x !== '/favicon.ico'), [])
  })
})
