// The Groovy is short, and a spot is written out only where a run shows that the short spelling does something else.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { reverse } from '../index.js'

const one = async (method, options) => (await reverse(`class A {\n    @GsNative\n    static ${method.replace(/\{([^]*)\}$/, '{/*$1*/}')}\n}`, options)).methods[0]
const body = m => m.groovy.trim().replace(/\n {8}/g, '\n')

describe('readable', () => {
  after(() => setTimeout(() => process.exit(process.exitCode), 500).unref())

  it('writes what differs only for unusual values short, and says what it takes for granted', async () => {
    const m = await one("m(a) { if (a && a.name) return 'x' + a.name; return a.other || 'none' }")
    assert.notEqual(m.status, 'native')
    assert.equal(body(m), "if (a && a.name) return 'x' + a.name\nreturn a.other ?: 'none'")
    assert.ok(Object.values(m.assumes).flat().includes('a.other'), JSON.stringify(m.assumes))
  })

  it('writes out the one spot where a run differs', async () => {
    const m = await one('m() { var list = []; if (list) return list.concat([1]); return 0 }')
    assert.equal(m.status, 'same')
    assert.equal(body(m), 'def list = []\nif (list != null) return list.concat([1])\nreturn 0')
  })

  it('leaves the other spots of that method short', async () => {
    const m = await one("m(a) { var o = {}; var r = o ? 1 : 2; if (a) r++; return r }")
    assert.equal(m.status, 'same')
    assert.match(m.groovy, /o != null \? 1 : 2/)
    assert.match(m.groovy, /if \(a\) r\+\+/)
  })

  it('never writes toString with a radix short: the Groovy way would drop the radix', async () => {
    // 0 prints the same in every radix, so a run alone would not notice
    const m = await one('m() { var seq = 0; return seq.toString(16) }')
    assert.match(m.groovy, /seq\."\$\{'toString'\}"\(16\)/)
  })

  it('writes every spot out when asked to', async () => {
    assert.match((await one('m(a) { return a ? 1 : 2 }', { exact: true })).groovy, /Boolean\(a\) \? 1 : 2/)
  })
})
