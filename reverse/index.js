// One file: its native methods converted, compared with what they were, and put back where they do the same.

import { compare } from './compare.js'
import { Unsupported, convert } from './convert.js'
import { runtime, transpile } from './java.js'
import { edit, groovyEdit, read } from './source.js'

const blank = '{\n}'

/** The file with every method emptied but `m`: its JavaScript, or `body` in its place. */
function outline(source, m, body) {
  const edits = source.statements.map(([a, b]) => [a, b, ''])
  for (const c of source.classes) {
    for (const k of c.ctors) edits.push([...k.range, blank])
    for (const x of c.methods) if (x === m) body && edits.push(groovyEdit(source.script, m, body)); else if (x.range) edits.push([...x.range, blank]); else if (x.hasBody) edits.push(groovyEdit(source.script, x, { groovy: '' }))
  }
  return edit(source.script, edits)
}

/** What the short spellings take for granted, by what it is: 'not undefined' => ['a.b', 'c']. */
function grouped(assumes) {
  const by = {}
  for (const { of, is } of assumes) (by[is] ??= new Set()).add(of)
  return Object.fromEntries(Object.entries(by).map(([is, set]) => [is, [...set]]))
}

/**
 * The shortest Groovy for `m` that does what its JavaScript does. Every spot starts short. A run that differs shows that
 * some spot has to be longer: the first spots that together put it right are looked for by halves, one at a time.
 */
async function settle(source, m, job, converter, exact) {
  const line = source.script.lastIndexOf('\n', m.open) + 1, indent = /^[ \t]*/.exec(source.script.slice(line))[0].length + 4
  const levels = new Map()
  const write = at => converter(m, m.owner, indent, spot => at.get(spot) ?? (exact ? Infinity : 0))
  const attempt = async (body, only) => {
    const { success, js, errors } = await transpile(outline(source, m, body))
    if (!success) return { status: 'different', why: 'the Groovy does not parse: ' + errors[0].split('\n').slice(0, 3).join(' ') }
    return compare({ ...job, converted: js, only })
  }
  for (let left = 60; ; left--) {
    const body = write(levels), result = await attempt(body)
    if (result.status !== 'different' || exact) return { body, result }
    const spots = [...body.spots].filter(([s, count]) => (levels.get(s) ?? 0) < count - 1)
    // The first `n` spots at least as long as `level`
    const raised = (n, level) => { const at = new Map(levels); for (const [s, count] of spots.slice(0, n)) at.set(s, Math.min(count - 1, Math.max(level, at.get(s) ?? 0))); return at }
    const rights = async at => { const r = await attempt(write(at), result.first?.run); return r.status !== 'different' }
    let level = 1
    while (level < 3 && !(spots.length && left && await rights(raised(spots.length, level)))) level++
    if (level === 3) {
      // A spelling can bring in spots of its own, so the last try is everything exact
      const last = converter(m, m.owner, indent), all = await attempt(last)
      return all.status === 'different' ? { body, result } : { body: last, result: all }
    }
    let few = 0, many = spots.length
    while (many - few > 1) { const half = (few + many) >> 1; if (await rights(raised(half, level))) many = half; else few = half }
    const [spot, count] = spots[many - 1]
    levels.set(spot, Math.min(count - 1, level))
  }
}

/**
 * Returns { text, methods, textWith }: the file as Groovy, and for each native method
 * { name, line, status: 'same' | 'listed' | 'native', why, accepted, first, raw, assumes, short, long, runs, reached, statements, groovy, was, is }, `was` and `is` for a person to compare.
 * `textWith(chosen)` is the file with only the methods converted that chosen(method) is true for.
 * `exact`: every spot in its exact spelling, right for any value and longer. `onMethod(method, count)` hears of each when it is done.
 */
export async function reverse(given, { vue = false, converter = convert, exact = false, onMethod } = {}) {
  const lines = given.includes('\r\n') ? '\r\n' : '\n', text = given.replaceAll('\r\n', '\n')
  const source = await read(text, vue)
  if (!source?.natives.length) return { text: given, methods: [], textWith: () => given }
  const js = await runtime(), edits = new Map()
  const classes = Object.fromEntries(source.classes.map(c => [c.name, [...c.fields.map(f => ({ ...f, isMethod: false })), ...c.methods.map(m => ({ name: m.name, isStatic: m.isStatic, isMethod: true }))]]))

  const methods = await Promise.all(source.natives.map(async m => {
    const answer = { name: `${m.owner.name}.${m.name}`, line: m.line }, native = why => Object.assign(answer, { status: 'native', why })
    if (source.classes.some(c => c.methods.includes(m) && c.methods.filter(x => x.name === m.name).length > 1)) return native('the class has two methods of this name')
    const before = await transpile(outline(source, m))
    if (!before.success) throw new Error(before.errors.join('\n'))
    try {
      const { body, result: { status, why, first, ...facts } } = await settle(source, m, { runtime: js, original: before.js, name: m.name, owner: m.owner.name, isStatic: m.isStatic, params: m.params, body: m.body, classes }, converter, exact)
      Object.assign(answer, facts, { groovy: body.groovy, raw: body.raw, assumes: grouped(body.assumes), short: body.assumes.length, long: body.spots.size - body.assumes.length, status })
      if (status === 'different' || status === 'untested') Object.assign(native(why ?? 'it does not do the same'), { first })
      else {
        const e = groovyEdit(source.script, m, body), indent = source.script.slice(source.script.lastIndexOf('\n', e[0]) + 1, e[0])
        edits.set(answer, e)
        Object.assign(answer, { was: source.script.slice(e[0], e[1]).replaceAll('\n' + indent, '\n'), is: e[2].replaceAll('\n' + indent, '\n') })
      }
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e
      native(e.message)
    }
    onMethod?.(answer, source.natives.length)
    return answer
  }))
  const whole = await transpile(edit(source.script, [...edits.values()]))
  if (!whole.success) throw new Error('The converted file does not transpile:\n' + whole.errors.join('\n'))
  const textWith = chosen => (source.above + edit(source.script, methods.filter(m => edits.has(m) && chosen(m)).map(m => edits.get(m))) + source.below).replaceAll('\n', lines)
  return { text: textWith(() => true), methods, textWith }
}
