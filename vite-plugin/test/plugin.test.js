import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { after, before, describe, it } from 'node:test'
import vue from '@vitejs/plugin-vue'
import { JSDOM } from 'jsdom'
import { build, createServer } from 'vite'
import grooves from '../index.js'

const root = fileURLToPath(new URL('./app', import.meta.url))
const config = { root, configFile: false, logLevel: 'silent', plugins: [grooves(), vue()] }

/** A module of its own, given as text. */
const inline = (name, code) => ({ name: 'inline', resolveId: id => id === name ? name : null, load: id => id === name ? code : null })

describe('vite build', () => {
  let bundle, window
  const text = selector => window.document.querySelector(selector).textContent
  const click = async selector => { window.document.querySelector(selector).click(); await new Promise(r => setTimeout(r, 100)) }

  before(async () => {
    const lib = { entry: 'main.js', formats: ['iife'], name: 'app', fileName: 'app' }
    const out = await build({ ...config, define: { 'process.env.NODE_ENV': '"production"' }, build: { lib, write: false, sourcemap: true, minify: false } })
    bundle = [out].flat()[0].output[0]
    window = new JSDOM('<div id="vue"></div><div id="react"></div>', { runScripts: 'outside-only', pretendToBeVisual: true }).window
    window.eval(bundle.code)
    await new Promise(r => setTimeout(r, 200))
  })
  after(() => window?.close())

  it('runs a Vue component whose script is Groovy', async () => {
    assert.equal(text('#vue h2'), '1 of 2 to do by 5 March 2026')
    await click('#vue button')
    assert.equal(text('#vue h2'), '2 of 3 to do by 5 March 2026')
  })

  it('runs a React component written in Groovy, with a class from another file', async () => {
    assert.equal(text('#react h2'), 'Total: R0')
    await click('#react button')
    await click('#react button:last-child')
    assert.equal(text('#react h2'), 'Total: R53')
  })

  it('exports the top-level names', () => assert.deepEqual({ ...window.prices }, { Espresso: 25, Croissant: 28 }))

  it('has one copy of the runtime, and only the parts in use', () => {
    const ids = Object.keys(bundle.modules).filter(id => id.includes('virtual:grooves/')).map(id => id.split('/').pop())
    assert.deepEqual(ids.sort(), ['d', 'time'])
  })

  it('maps back to the Groovy source', () => {
    const { sources, sourcesContent } = bundle.map
    const order = sources.findIndex(s => s.endsWith('Order.groovy'))
    assert.match(sourcesContent[order], /def \(cart, setCart\)/)
    assert.ok(sources.some(s => s.endsWith('Todo.vue')))
  })
})

describe('the dev server', () => {
  const load = async (code, name = '/case.groovy') => {
    const server = await createServer({ ...config, plugins: [inline(name, code), grooves(), vue()], server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true } })
    return server.ssrLoadModule(name)
  }
  const cases = {
    'the value of the last line': ['def a = 1\n[total: a + 1]', { total: 2 }],
    'what the last line returns': ['def a = 1\nreturn [total: a]', { total: 1 }],
    'a value from another module': ["require('./Money.groovy').default.name", 'Money']
  }

  for (const [name, [code, expected]] of Object.entries(cases)) {
    it(`exports ${name} by default`, async () => {
      const module = await load(code)
      assert.deepEqual(module.default, expected)
    })
  }

  it('exports several names from one declaration, and methods', async () => {
    const module = await load('def (a, b) = [1, 2]\ndef twice(x) { x * 2 }\nclass Last {}')
    assert.deepEqual([module.a, module.b, module.twice(4), module.Last.name], [1, 2, 8, 'Last'])
  })

  it('finds the packages a Groovy component uses when it starts', async () => {
    const problems = [], note = message => problems.push(message)
    const customLogger = { info() {}, warn: note, warnOnce: note, error: note, clearScreen() {}, hasErrorLogged: () => false, hasWarned: false }
    const server = await createServer({ ...config, customLogger, optimizeDeps: { force: true }, server: { middlewareMode: true, ws: false, hmr: false } })
    await server.transformRequest('/Todo.vue')
    await server.waitForRequestsIdle()
    const { code } = await server.transformRequest('/Todo.vue')
    assert.deepEqual(problems, [])
    assert.match(code, /deps\/vue\.js/)
  })

  it('reloads the page when the Groovy in a .vue file changes, and leaves the rest to the Vue plugin', async () => {
    const plugin = grooves(), sent = [], file = root + '/Todo.vue'
    const server = await createServer({ ...config, plugins: [plugin, vue()], server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true } })
    await server.ssrLoadModule('/Todo.vue')
    const source = await readFile(file, 'utf8')
    const change = text => plugin.handleHotUpdate.handler({ file, read: async () => text, server: { ws: { send: m => sent.push(m.type) } } })
    assert.equal(await change(source.replace('Add', 'Append')), undefined)
    assert.deepEqual([await change(source.replace('Ship it', 'Ship')), sent], [[], ['full-reload']])
  })

  it('says what to write instead of <script setup>', () =>
    assert.rejects(load('<script setup lang="groovy">\ndef a = 1\n</script>', '/Case.vue'), /<script lang="groovy"> that ends with \[setup:/))

  it('says where the Groovy is wrong', async () => {
    await assert.rejects(load('def a = 1\ndef b = '), e => {
      assert.match(e.message, /^Unexpected end of input/)
      assert.deepEqual([e.loc.line, e.loc.file], [2, '/case.groovy'])
      return true
    })
    const server = await createServer({ ...config, server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true } })
    await assert.rejects(server.ssrLoadModule('/Broken.vue'), e => e.loc.line === 7 && e.loc.file.endsWith('/Broken.vue'))
  })
})
