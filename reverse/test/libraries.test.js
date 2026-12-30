// Published libraries, to Groovy and back: both versions are used the same way and have to answer the same.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, describe, it } from 'node:test'
import vm from 'node:vm'
import { reverse } from '../index.js'
import { runtime, transpile } from '../java.js'
import { library } from '../library.js'

const file = path => readFileSync(new URL(`../node_modules/${path}`, import.meta.url), 'utf8')

const LIBRARIES = {
  Mitt: ['mitt/dist/mitt.mjs', `lib => {
    const seen = [], bus = lib(), note = (...a) => seen.push(a), any = (...a) => seen.push(['any', ...a])
    bus.on('a', note); bus.on('a', note); bus.on('*', any)
    bus.emit('a', [1, 2]); bus.off('a', note); bus.emit('a', { x: 1 }); bus.off('a'); bus.emit('a', 3); bus.emit('b')
    bus.off('a', any); bus.off('c')
    return [seen, [...bus.all.keys()], bus.all.get('a')]
  }`],
  Cookies: ['js-cookie/dist/js.cookie.mjs', `lib => {
    const out = [], jar = {}
    globalThis.document = { get cookie() { return Object.entries(jar).map(x => x.join('=')).join('; ') }, set cookie(s) { out.push(s); const [k, v] = s.split(';')[0].split(/=(.*)/s); jar[k] = v } }
    lib.set('a b', 'x;y=z'); lib.set('n', '"quoted"', { expires: new Date(0), secure: true, domain: '', path: '/;evil' }); lib.remove('gone', { path: '/p' })
    const other = lib.withConverter({ read: v => 'read ' + v, write: v => v.toUpperCase() }).withAttributes({ sameSite: 'Lax' })
    other.set('up', 'low'); jar.bad = '%'
    return [out.map(s => s.replace(/expires=[^;]*/, 'expires')), lib.get(), lib.get('a b'), other.get('up'), Object.isFrozen(lib.attributes), other.attributes]
  }`],
  Klona: ['klona/dist/index.mjs', `(lib, exact) => {
    class Point { constructor() { this.x = 0 } sum() { return this.x + 1 } }
    const p = Object.assign(new Point(), { x: 4 }), from = { a: [1, [2]], d: new Date(5), r: /a/gi, m: new Map([['k', { v: 1 }]]), s: new Set([[1]]), p, n: null, u: new Uint8Array([1, 2]), o: exact ? Object.create({ inherited: 1 }) : { inherited: 1 } }   // the short for...in takes it for granted that nothing is inherited
    const to = lib(from)
    from.a[1].push(3); from.m.get('k').v = 2; p.x = 9; from.u[0] = 7
    return [to.a, +to.d, String(to.r), [...to.m], [...to.s], to.p instanceof Point, to.p.sum(), to.n, [...to.u], to.o.inherited, Object.keys(to), lib(5), lib('x'), lib(JSON.parse('{"__proto__":{"y":1}}')).y]
  }`]
}

describe('libraries', () => {
  after(() => setTimeout(() => process.exit(process.exitCode), 500).unref())

  for (const exact of [false, true]) for (const [name, [path, use]] of Object.entries(LIBRARIES)) it(`${name}, ${exact ? 'exact' : 'short'}`, async () => {
    const native = library(file(path), name), { text, methods: [m] } = await reverse(native, { exact })
    assert.notEqual(m.status, 'native', `${m.why} ${JSON.stringify(m.first)}`)
    assert.doesNotMatch(text, /@GsNative/)
    const answers = []
    for (const source of [native, text]) {
      const { js } = await transpile(source), context = vm.createContext({ console })
      answers.push(vm.runInContext(`${await runtime()};(function () { ${js}; return JSON.stringify((${use})(${name}.make(), ${exact}), (k, v) => v === undefined ? null : v) })()`, context))
    }
    assert.ok(answers[0].length > 60)
    assert.equal(answers[1], answers[0])
  })
})
