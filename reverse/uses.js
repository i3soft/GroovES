// What a method does with each value it meets, so that the mock browser can hand it values that lead somewhere:
// a string where it calls trim(), one of the words it compares with, a list where it loops.
//
// Values are known by key: 'a:0' an argument, 'g:x' a global, '.x' a property of that name, 'x()' what a method of that
// name returns, 'cb:x:0:0' what x() gives the function it is passed. `key[]` is an element, `key>` what a promise holds.

import { ARRAY_ONLY, RUNS_NOW, STRING_ONLY } from './api.js'
import { isFunction, walk } from './scope.js'

const ELEMENT = new Set(['find', 'pop', 'shift', 'at', 'item'])
const SAME = new Set(['filter', 'slice', 'sort', 'reverse', 'concat', 'bind'])
const REAL = new Set(['Object', 'Math', 'JSON', 'Array', 'String', 'Number', 'Reflect', 'Date', 'Promise'])

/** A string the pattern matches, for the simple ones. */
function sample(source) {
  let s = source.replace(/\\[dw]/g, '7').replace(/\\s/g, ' ').replace(/\\[bB]/g, '').replace(/\(\?[:=!]/g, '(').replace(/\[\^[^\]]*\]/g, 'q').replace(/\[(\\?.)[^\]]*\]/g, '$1')
  for (let was; was !== s;) { was = s; s = s.replace(/\(([^()|]*)(\|[^()]*)?\)/g, '$1') }
  s = s.split('|')[0].replace(/\{\d+(,\d*)?\}/g, '').replace(/([^\\])[*+?]+/g, '$1').replace(/^\^|\$$/g, '').replace(/(^|[^\\])\./g, '$1x').replace(/\\(.)/g, '$1')
  try { return new RegExp(source, 'i').test(s) ? s : null } catch { return null }
}

export function usesOf(fn) {
  const parent = new Map(), info = new Map()
  const root = k => { while (parent.has(k)) k = parent.get(k); return k }
  const of = k => { k = root(k); if (!info.has(k)) info.set(k, { props: new Set(), lits: new Set(), texts: new Set() }); return info.get(k) }
  function union(a, b) {
    if (!a || !b) return a ?? b
    of(a); of(b)
    a = root(a); b = root(b)
    if (a === b) return a
    const from = info.get(b), to = info.get(a)
    for (const k in from) if (from[k] instanceof Set) from[k].forEach(x => to[k].add(x)); else if (typeof from[k] === 'string' && to[k]) union(to[k], from[k]); else to[k] = from[k]
    info.delete(b)
    parent.set(b, a)
    return a
  }
  const ids = new Map(), id = o => { if (!ids.has(o)) ids.set(o, ids.size); return ids.get(o) }
  const elem = k => { if (!k) return null; const u = of(k); return u.elem ??= k + '[]' }
  const held = k => { if (!k) return null; const u = of(k); return u.held ??= k + '>' }

  function key(n) {
    switch (n?.type) {
      case 'Identifier': return n.binding ? n.binding.kind === 'param' && n.binding.scope.node === fn ? 'a:' + fn.params.findIndex(p => p.name === n.name) : 'v:' + id(n.binding) : n.name === 'undefined' ? null : 'g:' + n.name
      case 'MemberExpression': return n.computed ? n.property.type === 'Literal' && typeof n.property.value === 'string' ? '.' + n.property.value : elem(key(n.object)) : '.' + n.property.name
      case 'ChainExpression': return key(n.expression)
      case 'AwaitExpression': return held(key(n.argument))
      case 'AssignmentExpression': return key(n.left)
      case 'ArrayExpression': { const k = 'list:' + id(n); n.elements.forEach(e => e && union(elem(k), key(e))); return k }
      case 'ConditionalExpression': return union(key(n.consequent), key(n.alternate))
      case 'LogicalExpression': return n.operator === '&&' ? key(n.right) : union(key(n.left), key(n.right))
      case 'ThisExpression': return 'this'
      case 'NewExpression': return n.callee.type === 'Identifier' && !n.callee.binding ? 'new ' + n.callee.name : null
      case 'CallExpression': {
        const c = n.callee
        if (c.type === 'Identifier') return c.binding ? key(c) + '()' : c.name + '()'
        if (c.type !== 'MemberExpression') return null
        const name = c.computed ? '[]' : c.property.name
        if (c.object.name === 'JSON' && name === 'parse') return 'json:' + id(n)
        if (REAL.has(c.object.name) && !c.object.binding) return null
        return ELEMENT.has(name) ? elem(key(c.object)) : SAME.has(name) || name === 'catch' ? key(c.object) : name === 'then' ? then(n) : name + '()'
      }
      default: return null
    }
  }
  /** What a promise's then() promises: what its function returns, or what that promises. */
  function then(n) {
    const k = 'then:' + id(n)
    if (info.has(root(k))) return k
    const inner = held(k)
    functionsOf(n.arguments[0] ?? { type: '' }).forEach(f => returned(f, r => { const rk = key(r); if (rk) union(inner, of(rk).held ?? rk) }))
    return k
  }
  function returned(f, give) {
    if (f.body.type !== 'BlockStatement') give(f.body)
    else walk(f.body, r => { if (isFunction(r)) return false; if (r.type === 'ReturnStatement' && r.argument) give(r.argument) })
  }
  const stored = {}   // functions put on a property, by its name
  walk(fn, n => { if (n.type === 'AssignmentExpression' && isFunction(n.right) && n.left.type === 'MemberExpression' && !n.left.computed) (Object.hasOwn(stored, n.left.property.name) ? stored[n.left.property.name] : stored[n.left.property.name] = []).push(n.right) })
  const functionsOf = n => isFunction(n) ? [n] : n.type === 'MemberExpression' && !n.computed && Object.hasOwn(stored, n.property.name) ? stored[n.property.name] : n.type === 'Identifier' && n.binding ? [...n.binding.writes, ...(n.binding.kind === 'function' ? n.binding.decls : [])].filter(w => w && isFunction(w)) : []
  /** Is it asked whether there is one? */
  const tested = n => { const p = n.parent; return (/^(If|Conditional)/.test(p.type) && p.test === n) || p.type === 'LogicalExpression' || (p.type === 'UnaryExpression' && /^(!|typeof)$/.test(p.operator)) || (p.type === 'BinaryExpression' && /^[!=]=/.test(p.operator)) || (p.type === 'CallExpression' && p.callee.name === 'Boolean') }
  const linked = new Set()
  const gives = (f, name) => linked.add(f) && f.params.forEach((p, j) => p.type === 'Identifier' && union(name + ':' + j, key(p)))

  walk(fn, n => {
    if (n.type === 'VariableDeclarator' && n.init && n.id.type === 'Identifier') union(key(n.id), key(n.init))
    if (n.type === 'AssignmentExpression') {
      if (n.operator === '=') union(key(n.left), key(n.right))
      if (n.left.type === 'MemberExpression') functionsOf(n.right).forEach(f => gives(f, n.left.computed ? 'cb:[]' : 'cb:.' + n.left.property.name))
    }
    if (n.type === 'Property' && !n.computed && n.parent.type === 'ObjectExpression') functionsOf(n.value).forEach(f => gives(f, 'cb:.' + (n.key.name ?? n.key.value)))
    if (/^For(In|Of)Statement$/.test(n.type)) {
      const t = n.left.type === 'VariableDeclaration' ? n.left.declarations[0].id : n.left, k = key(n.right)
      if (k) { of(k)[n.type === 'ForOfStatement' ? 'arr' : 'plain'] = true; if (n.type === 'ForOfStatement') union(key(t), elem(k)) }
    }
    if (n.type === 'SwitchStatement') { const k = key(n.discriminant); if (k) n.cases.forEach(c => c.test?.type === 'Literal' && of(k).lits.add(c.test.value)) }
    if (n.type === 'CallExpression') functionsOf(n.callee).forEach(f => {
      n.arguments.forEach((a, i) => { if (f.params[i]?.type === 'Identifier') union(key(f.params[i]), key(a)) })
      if (n.callee.type === 'Identifier' && !f.async) returned(f, r => union(key(n), key(r)))
    })
    if (n.type === 'CallExpression' || n.type === 'NewExpression') {
      const c = n.callee, from = c.binding?.writes[0], name = c.type === 'Identifier' ? from?.type === 'MemberExpression' && !from.computed ? from.property.name : c.name : c.property && !c.computed ? c.property.name : '[]', on = c.type === 'MemberExpression' ? key(c.object) : null
      n.arguments.forEach((a, i) => functionsOf(a).forEach(f => {
        linked.add(f)
        if (name === 'then') { if (i === 0 && f.params[0]?.type === 'Identifier') union(held(on), key(f.params[0])) }
        else if (RUNS_NOW.has(name) && on) { const p = f.params[name === 'reduce' ? 1 : 0]; if (p?.type === 'Identifier') union(elem(on), key(p)) }
        else gives(f, `cb:${name}:${i}`)
      }))
      const first = n.arguments[0], k = first && key(first)
      if (c.type === 'MemberExpression' && on && first?.type === 'Literal' && typeof first.value === 'string') {
        if (/^(indexOf|includes|startsWith|endsWith|lastIndexOf)$/.test(name)) { const u = of(on); u.str = true; u.lits.add(first.value); u.texts.add(first.value + ' and ' + first.value); u.texts.add('see ' + first.value) }
        if (/^(split|replace)$/.test(name) && first.value) of(on).texts.add(['a', 'b c', ''].join(first.value))
      }
      const pattern = n.arguments.find(a => a.type === 'Literal' && a.regex)
      if (pattern && on) { const t = sample(pattern.regex.pattern); if (t) { of(on).str = true; of(on).texts.add(t); of(on).texts.add(`x ${t} y ${t}`) } }
      if (name === 'test' || name === 'exec') { const p = c.object?.regex ?? c.object?.binding?.writes[0]?.regex, t = p && sample(p.pattern); if (k) { of(k).str = true; if (t) { of(k).texts.add(t); of(k).texts.add(`x ${t} y`) } } }
      if (k && c.object?.name === 'JSON' && name === 'parse') of(k).json = 'json:' + id(n)
      if (k && /^parse(Int|Float)$|^Number$/.test(name)) { of(k).texts.add('42'); of(k).texts.add('7.5px'); of(k).num = true }
      if (k && c.object?.name === 'Object') of(k).plain = true
      if (k && (name === 'from' || name === 'isArray') && c.object?.name === 'Array') of(k).arr = true
      if (k && c.name === 'Date') { of(k).texts.add('2026-03-04T05:06:07Z'); of(k).num = true }
    }
    const p = n.parent
    if (n.type === 'Identifier' && !n.binding && ((p.type === 'MemberExpression' && p.property === n && !p.computed) || (p.type === 'Property' && p.key === n && !p.computed && !p.shorthand))) return
    const k = key(n)
    if (!k || !p) return
    const u = of(k)
    if (tested(n)) u.tested = true
    if (p.type === 'MemberExpression' && p.object === n) {
      const name = p.property.name, called = p.parent.type === 'CallExpression' && p.parent.callee === p
      if (p.computed) { if (/^number$/.test(typeof p.property.value)) u.arr = true; else u.plain = true }
      else if (/^(then|catch|finally)$/.test(name) && called) held(k)
      else if (called && STRING_ONLY.has(name)) u.str = true
      else if (called && ARRAY_ONLY.has(name)) u.arr = true
      else if (called && /^(indexOf|includes|slice|concat|lastIndexOf)$/.test(name)) u[p.parent.arguments[0]?.value === 0 || typeof p.parent.arguments[0]?.value === 'string' ? 'str' : 'list'] = true
      else if (called && /^(getTime|toISOString|getFullYear|toLocale\w*String|getHours)$/.test(name)) u.date = true
      else if (called && name === 'toFixed') u.num = true
      else if (name === 'length') u.list = true
      else if (/^(call|apply|bind)$/.test(name)) u.called = true
      else u.props.add(name)
    } else if (p.type === 'MemberExpression' && p.property === n) { u.str = u.index = true }
    else if (p.type === 'AwaitExpression') held(k)
    else if ((p.type === 'CallExpression' || p.type === 'NewExpression') && p.callee === n) u.called = true
    else if (p.type === 'SpreadElement' && p.parent.type !== 'ObjectExpression') u.arr = true
    else if (p.type === 'BinaryExpression') {
      const other = p.left === n ? p.right : p.left
      if (other.type === 'Literal' && /^[!=]==?$/.test(p.operator)) { if (other.value !== null) u.lits.add(other.value) }
      else if (/^([-*/%]|[<>]=?)$/.test(p.operator)) u.num = true
      else if (p.operator === '+') u.text = true
      else if (p.operator === 'instanceof' && p.right === n) u.called = true
      else if (p.operator === 'instanceof' && p.left === n && /^(Date|Array|Map|Set|Promise)$/.test(other.name)) u[{ Date: 'date', Array: 'arr', Map: 'map', Set: 'set' }[other.name] ?? 'plain'] = true
    } else if (p.type === 'UnaryExpression' && p.operator === 'typeof' && p.parent.type === 'BinaryExpression') {
      const t = p.parent.right.value
      if (t === 'string') u.str = true
      else if (t === 'function') u.called = true
      else if (t === 'number') u.num = true
      else if (t === 'boolean') u.lits.add(true)
      else if (t === 'object') u.plain = true
      else u.optional = true
    } else if (p.type === 'TemplateLiteral') u.text = true
  })

  walk(fn, n => { if (n !== fn && isFunction(n) && !linked.has(n)) gives(n, 'cb:[]') })

  const keys = {}
  for (const k of new Set([...parent.keys(), ...info.keys()])) keys[k] = root(k)
  const facts = {}
  for (const [k, u] of info) facts[k] = { ...u, props: [...u.props], lits: [...u.lits], texts: [...u.texts], elem: u.elem && root(u.elem), held: u.held && root(u.held), json: u.json && root(u.json) }
  return { keys, facts, of: n => { const k = key(n); return (k && info.get(root(k))) || { props: new Set(), lits: new Set(), texts: new Set() } } }
}
