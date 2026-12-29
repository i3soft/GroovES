// A Groovy source, or the script of a .vue file: its classes, its @GsNative methods, and putting other bodies in their place.

import { ask, inspect } from './java.js'

const NATIVE = /@GsNative\b[ \t]*\r?\n?/

export async function read(text, isVue = false) {
  let script = text, above = ''
  if (isVue) {
    const section = await ask({ vue: text })
    if (!section || !/groovy/i.test(section.attrs)) return null
    script = section.body
    const at = text.split('\n').slice(0, section.line).join('\n').length
    above = text.slice(0, text.indexOf(script, Math.max(0, at - 1)))
  }
  const found = await inspect(script)
  if (found.errors) throw new Error(found.errors.join('\n'))
  const starts = [0]
  for (let i = script.indexOf('\n'); i >= 0; i = script.indexOf('\n', i + 1)) starts.push(i + 1)
  const offset = (line, column) => Math.min(script.length, starts[line - 1] + column - 1)

  for (const c of found.classes) {
    const methods = new Set(c.methods.map(m => m.name)), owner = { name: c.name, fields: c.fields, methods, members: new Set([...c.fields.map(f => f.name), ...methods]) }
    for (const m of c.methods) {
      m.owner = owner
      m.line = m.at[0] + above.split('\n').length - 1
      if (!m.native) { if (m.code) m.range = [offset(m.code[0], m.code[1]), offset(m.code[2], m.code[3])]; continue }
      // the emitter's own reading: the first /* to the last */ on the lines of the method
      m.from = offset(m.at[0], m.at[1])
      const end = starts[m.at[2]] ?? script.length + 1, open = script.indexOf('/*', bodyStart(script, m, offset)), close = script.lastIndexOf('*/', end)
      m.hasBody = open >= 0 && close > open && open < end
      if (m.hasBody) { m.body = script.slice(open + 2, close); m.open = script.lastIndexOf('{', open); m.close = script.indexOf('}', close) + 1 }
    }
    for (const k of c.ctors) k.range = [offset(k.code[0], k.code[1]), offset(k.code[2], k.code[3])]
  }
  return { script, above, below: text.slice(above.length + script.length), classes: found.classes, names: found.names,
    statements: found.script.map(p => [offset(p[0], p[1]), offset(p[2], p[3])]), natives: found.classes.flatMap(c => c.methods.filter(m => m.native && m.hasBody)) }
}

// A comment may stand between the annotation and the name, so the body starts after the parameters.
function bodyStart(script, m, offset) {
  const from = offset(m.at[0], m.at[1]), name = new RegExp(`(?:'${m.name}'|"${m.name}"|\\b${m.name.replace(/\$/g, '\\$')})\\s*\\(`, 'g')
  name.lastIndex = from
  const at = name.exec(script)?.index ?? from
  return script.indexOf('{', script.indexOf(')', at))
}

/** The script with edits [start, end, text] made. */
export function edit(script, edits) {
  let out = '', at = 0
  for (const [from, to, text] of edits.sort((a, b) => a[0] - b[0])) { out += script.slice(at, from) + text; at = to }
  return out + script.slice(at)
}

/** The edit that gives a native method its Groovy body. */
export function groovyEdit(script, m, { groovy, isVoid }) {
  const lineStart = script.lastIndexOf('\n', m.open) + 1
  let head = script.slice(m.from, m.open).replace(NATIVE, '').replace(/^[ \t]+/, '')
  if (isVoid) head = /\bdef\b/.test(head) ? head.replace(/\bdef\b/, 'void') : head.replace(/((?:\b(?:static|private|protected|public|final)\s+)+)/, '$1void ')
  return [m.from, m.close, `${head}{\n${groovy}${groovy ? '\n' : ''}${/^[ \t]*/.exec(script.slice(lineStart))[0]}}`]
}
