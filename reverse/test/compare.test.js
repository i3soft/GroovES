// The comparison has to notice a wrong conversion. Each entry is a method and a fault planted in its Groovy:
// as converted it does the same, with the fault it does not.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { convert } from '../convert.js'
import { reverse } from '../index.js'

const inClass = (method, members = '', after = '') => `class Page {\n${members}\n    @GsNative\n    ${method.replace(/\{([^]*)\}$/, '{/*$1*/}')}\n}\n${after}`

const FAULTS = [
  ['an empty list taken for false', 'static m(list) { if (list) document.title = "some"; list.forEach(function (x) { alert(x) }) }', 'Boolean(list)', 'list'],
  ['|| on an empty list', 'static m(list) { var l = list || null; return l === null ? 1 : l.map(function (x) { return x.id }) }', 'Boolean(list) ? list : null', 'list ?: null'],
  ['split that drops empty fields', "static m(s) { return s.split(',').length }", "',', -1", "','"],
  ['sort by value', "static m(list) { list.forEach(function (x) { x.trim() }); return list.map(function (x) { return x.length }).sort() }", '."${\'sort\'}"()', '.sort()'],
  ['every match replaced', "static m(s) { return s.replace('b', '-') + s.replace(' ', '') }", "replaceFirst(' '", "replaceAll(' '"],
  ['a list printed the Groovy way', "static m(list) { list.forEach(function (x) { }); return 'n' + list }", 'String(list)', 'list'],
  ['a method that calls itself', 'static setTimeout(f, ms) { setTimeout(f, ms) }', 'globalThis.setTimeout', 'setTimeout'],
  ['a static field for the global of that name', 'static m() { return document.title }', 'globalThis.document', 'document', '    static document'],
  ['a caught TypeError that never comes', "static m(e) { try { e.target.focus(); return 1 } catch (x) { return 2 } }", /Objects\.requireNonNull\((.*)\)\.focus/, '$1.focus'],
  ['a call left out', "static m(el) { el.focus(); el.select() }", 'el.select()', ''],
  ['two calls the other way round', "static m(el) { el.focus(); el.select() }", /(el\.focus\(\))(\s+)(el\.select\(\))/, '$3$2$1'],
  ['a wrong property', "static m(el) { el.hidden = true }", 'el.hidden', 'el.disabled'],
  ['a wrong value', "static m(el) { el.width = 5 }", '5', '6'],
  ['a branch that is rarely taken', "static m(e) { if (e.kind === 'paste' && e.size > 3) alert('big'); return 0 }", "alert('big')", "alert('bad')"],
  ['a timer callback', "static m(el) { setTimeout(function () { el.focus() }, 100) }", 'el.focus()', 'el.blur()'],
  ['an event handler', "static m(el) { el.addEventListener('keydown', function (e) { if (e.key === 'Enter') e.preventDefault() }) }", "'Enter'", "'Escape'"],
  ['a handler set as a property', "static m(blob, cb) { var r = new FileReader(); r.onload = function () { cb(r.result) }; r.readAsText(blob) }", 'cb(r.result)', 'cb(r)'],
  ['what a promise brings', "static m(url, cb) { fetch(url).then(function (r) { return r.json() }).then(function (d) { cb(d.name) }).catch(function () { cb(null) }) }", "'d is null').name", "'d is null').id"],
  ['a second write to a global', 'static m(a) { window.lastSeen = a; window.lastSeen = 2 }', 'lastSeen = 2', 'lastSeen = 3'],
  ['a global whose name is computed', "static m(a) { window['x' + a] = 1 }", '= 1', '= 2'],
  ['a field of another class', 'static m(a) { Other.total = a }', 'Other.total', 'Other.sum', '', 'class Other { static def total = 0, sum = 0 }'],
  ['a function put on window', "static m(el) { window.onSave = function (e) { if (e.done) el.hidden = true } }", 'e.done', '!e.done'],
  ['an error in a promise that is caught', "static m(el, cb) { new Promise(function (ok) { el.width = 1; ok() }).catch(function () { cb('failed') }) }", "Objects.requireNonNull(el, 'el is null')", 'el'],
  ['a missing await', "static m(url) { return (async function () { var r = await fetch(url); return r.ok })() }", '.await()', ''],
  ['a field written elsewhere', 'def m(v) { this.count = v }', 'count = v', 'total = v', '    def count = 0, total = 0'],
  ['`this` for the object a method is bound to', 'def m() { var me = this; return me.count }', "nativeJs('_self')", 'this', '    def count = 0'],
  ['a variable shared by the rounds of a loop', 'static m() { var f = []; for (var i = 0; i < 3; i++) f.push(function () { return i }); return f.map(function (g) { return g() }) }', /def i\n([^]*)i = 0\n\s*for \(;/, '$1for (int i = 0;'],
  ['JSON of a missing value', 'static m(from) { var o = {}; o.a = from["x-y"]; return JSON.stringify(o) }', '."${\'x-y\'}"', "['x-y']"]
]

describe('the comparison', () => {
  after(() => setTimeout(() => process.exit(process.exitCode), 500).unref())

  for (const [name, method, was, is, members, other] of FAULTS) it(`notices ${name}`, async () => {
    const source = inClass(method, members, other), right = (await reverse(source, { exact: true })).methods[0]
    assert.notEqual(right.status, 'native', `${right.why} ${JSON.stringify(right.first)}\n${right.groovy}`)
    assert.equal(right.reached, right.statements, `not reached: ${right.missed}`)
    const wrong = (await reverse(source, {
      exact: true,
      converter: (...args) => {
        const c = convert(...args), groovy = c.groovy.replace(was, is)
        assert.notEqual(groovy, c.groovy, `nothing to plant the fault in:\n${c.groovy}`)
        return { ...c, groovy }
      }
    })).methods[0]
    assert.equal(wrong.status, 'native', `went unnoticed:\n${wrong.groovy}`)
    assert.equal(wrong.why, 'it does not do the same')
  })

  it('does not take a loop without end for carrying on where JavaScript throws', async () => {
    const [m] = (await reverse(inClass("static m(n) { while (n.id !== 'x') n = n.next; return n }"))).methods
    assert.deepEqual([m.status, m.first.is], ['native', 'never ends'])
  })

  it('counts a statement after an error as not reached', async () => {
    const [m] = (await reverse(inClass("static m(el, k) { if (k === 'x') { el.focus(); null.x; alert('no') } switch (k) { case 'a': for (var i = 0, n = 2; i < n; i++) el.blur(); break; default: el.click() } }"))).methods
    assert.deepEqual([m.reached, m.statements, m.missed], [9, 10, ["alert('no')"]])
  })

  it('converts only the methods asked for, and keeps the line ends', async () => {
    const source = 'class Page {\r\n    @GsNative\r\n    static a(x) {/* return x.b; */}\r\n\r\n    @GsNative\r\n    static c(x) {/* return x.d; */}\r\n}\r\n'
    const { methods, text, textWith } = await reverse(source)
    assert.equal(text.includes('@GsNative'), false)
    assert.equal(textWith(m => m.name === 'Page.c'), 'class Page {\r\n    @GsNative\r\n    static a(x) {/* return x.b; */}\r\n\r\n    static c(x) {\r\n        return x.d\r\n    }\r\n}\r\n')
    assert.equal(textWith(() => false), source)
    assert.deepEqual([methods[1].was, methods[1].is], ['@GsNative\nstatic c(x) {/* return x.d; */}', 'static c(x) {\n    return x.d\n}'])
  })

  it('lists the differences that are accepted', async () => {
    const statusOf = async m => { const r = (await reverse(inClass(m))).methods[0]; return [r.status, ...r.accepted] }
    assert.deepEqual(await statusOf('static m(a) { return a.b === 1 }'), ['listed', 'throws'])
    assert.deepEqual(await statusOf('static m() { return 0.1 + 0.2 }'), ['listed', 'digits'])
    assert.deepEqual(await statusOf('static m(f) { try { return f.x.y } catch (e) { return String(e) } }'), ['listed', 'message'])
    assert.deepEqual(await statusOf('static m() { return [1][5] }'), ['listed', 'undefined'])
  })
})
