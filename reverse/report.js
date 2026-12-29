// The report on converted files, as Markdown.

import { ACCEPTED } from './compare.js'

const code = s => '`' + String(s).replace(/`/g, "'").replace(/\s*\n\s*/g, ' ') + '`'
const count = (list, test) => list.filter(test).length
const LABEL = { same: 'same', listed: 'same except', native: 'left native' }

/** files: [{ file, methods }] as reverse() returns them. */
export function report(files) {
  const all = files.flatMap(f => f.methods), out = ['# @GsNative methods converted to Groovy', '']
  const by = s => count(all, m => m.status === s)
  out.push('| Result | Methods |', '|---|---|',
    `| Same | ${by('same')} |`, `| Same except listed differences | ${by('listed')} |`, `| Left native | ${by('native')} |`, `| **Total** | **${all.length}** |`, '')
  const listed = Object.entries(ACCEPTED).map(([k, text]) => [text, count(all, m => m.status === 'listed' && m.accepted.includes(k))]).filter(x => x[1])
  if (listed.length) out.push('Listed differences, a method can have more than one:', '', ...listed.map(([t, n]) => `- ${t}: ${n}`), '')
  const done = all.filter(m => m.status !== 'native'), raw = count(done, m => m.raw.length), part = done.filter(m => m.reached < m.statements)
  if (done.length) out.push(`${done.length - raw} of the ${done.length} converted methods are Groovy throughout; ${raw} keep some JavaScript in \`nativeJs('...')\`. In ${part.length} the comparison did not reach every statement; those are named below.`, '')
  const sum = k => done.reduce((s, m) => s + m[k], 0), taken = {}
  for (const m of done) for (const [is, of] of Object.entries(m.assumes)) taken[is] = (taken[is] ?? 0) + of.length
  if (sum('short')) out.push(`${sum('short')} spots are written short, right for the usual values; ${sum('long')} are written out in full. What the short ones take for granted, named for each method below:`, '',
    ...Object.entries(taken).sort((a, b) => b[1] - a[1]).map(([is, n]) => `- ${is}: ${n}`), '')

  for (const { file, methods } of files) {
    if (!methods.length) continue
    out.push(`## ${file}`, '', '| Method | Line | Result | Statements reached | Notes |', '|---|---|---|---|---|')
    for (const m of methods) {
      const notes = m.status === 'native' ? [m.why + (m.first ? `. Run ${m.first.run}, step ${m.first.step}: was ${code(m.first.was.slice(0, 160))}, became ${code(m.first.is.slice(0, 160))}` : '')]
        : [...m.accepted.map(k => ACCEPTED[k]), ...(m.raw.length ? [`keeps ${m.raw.length} × nativeJs`] : []), ...(m.missed?.length ? ['never reached: ' + m.missed.slice(0, 3).map(code).join(', ') + (m.statements - m.reached > 3 ? ` and ${m.statements - m.reached - 3} more` : '')] : [])]
      out.push(`| ${m.name} | ${m.line} | ${LABEL[m.status]} | ${m.statements === undefined ? '' : `${m.reached} of ${m.statements}`} | ${notes.join('; ').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')} |`)
    }
    const short = methods.filter(m => m.status !== 'native' && Object.keys(m.assumes).length)
    if (short.length) out.push('', 'Written short, which is right where:', '', ...short.flatMap(m => [`- ${m.name}`, ...Object.entries(m.assumes).map(([is, of]) => `  - ${is}: ${of.map(x => code(x.length > 50 ? x.slice(0, 49) + '…' : x)).join(', ')}`)]))
    out.push('')
  }
  return out.join('\n')
}
