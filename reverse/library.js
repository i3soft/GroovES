// A JavaScript module as a Groovy source: a class with one native method, which returns what the module exports.

import { parse } from 'acorn'
import { Unsupported } from './convert.js'
import { edit } from './source.js'

export function library(text, name) {
  const edits = [], names = {}, above = []
  const program = parse(text, { ecmaVersion: 'latest', sourceType: 'module',
    onComment: (block, words, from, to) => { if (block) edits.push([from, to, '']); if (words.startsWith('!')) above.push(`/*${words}*/\n`) },
    // The body stands in a Groovy comment, which the first */ would end.
    onToken: ({ type, start, end, value }) => {
      if (type.label === 'regexp' && value.pattern.endsWith('*')) edits.push([start, end, `/${value.pattern.slice(0, -1)}${/\\$/.test(value.pattern.slice(0, -1)) ? 'x2a' : '{0,}'}/${value.flags}`])
      else if (/^(string|regexp|template)$/.test(type.label) && text.slice(start, end).includes('*/')) edits.push([start, end, text.slice(start, end).replaceAll('*/', '*\\/')])
    } })
  for (const n of program.body) {
    if (n.type === 'ImportDeclaration' || n.source) throw new Unsupported('it imports another module')
    const d = n.declaration
    if (n.type === 'ExportDefaultDeclaration') {
      names.default = d.id?.name ?? 'exported'
      edits.push([n.start, d.start, d.id ? '' : 'var exported = '])
    } else if (n.type === 'ExportNamedDeclaration') {
      if (d) for (const x of d.declarations ?? [d]) names[x.id.name] = x.id.name
      else for (const s of n.specifiers) names[s.exported.name] = s.local.name
      edits.push([n.start, d?.start ?? n.end, ''])
    }
  }
  const all = Object.entries(names)
  if (!all.length) throw new Unsupported('it exports nothing')
  const body = edit(text, edits).trim().replace(/^/gm, '        ').replace(/[ \t]+$/gm, '')
  return `${above.join('')}class ${name} {

    @GsNative
    static make() {/*
${body}
        return ${all.length === 1 ? all[0][1] : `{ ${all.map(([k, v]) => `${k}: ${v}`).join(', ')} }`}
    */}
}
`
}
