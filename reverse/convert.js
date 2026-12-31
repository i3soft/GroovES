// The JavaScript of one method, written again as Groovy that GroovES turns back into the same logic.
//
// Groovy that reads like the JavaScript often means something else: [] is false, 'a' + list prints the list the Groovy way,
// sort() orders numbers by value. Where that is so a spot has more than one spelling, from the short one, right for the
// usual values, to the exact one, right for all. The caller says which, spot by spot.
// What has no Groovy spelling stays JavaScript, as nativeJs('...') around that expression alone.

import { parse } from 'acorn'
import { usesOf } from './uses.js'
import { DROPS_RESULT, GLOBALS, HIDDEN_IN_HANDLERS, HOLDS, LOCATION, PRESENT, RETURNS, RUNS_NOW } from './api.js'
import { GROOVY_WORDS, analyse, inLoop, isFunction, rename, targets, walk } from './scope.js'

/** Thrown when a method has to stay as it is; the message says why. */
export class Unsupported extends Error {}

// ---- kinds: what is certain about a value. 'x?' may also be null, '~string' undefined, 'number?' NaN ----

const TRUTH_IS_THE_SAME = new Set(['string', 'string?', '~string', 'number', 'boolean', 'null', 'undef', 'fn', 'regexp', 'host'])
const TEXT_IS_THE_SAME = new Set(['string', 'string?', 'number', 'number?', 'boolean', 'null'])
const PRIMITIVE = new Set(['string', 'number', 'boolean', 'null'])
const NEVER_NULL = new Set(['string', 'number', 'number?', 'boolean', 'fn', 'regexp', 'host', 'array', 'object', 'set', 'map'])

function join(a, b) {
  if (a === b || b == null) return a
  if (a == null) return b
  const both = new Set([a, b])
  if ([...both].every(k => /^string\??$|^null$/.test(k))) return 'string?'
  if ([...both].every(k => /string|^null$|^undef$/.test(k))) return '~string'
  if ([...both].every(k => /^number/.test(k))) return 'number?'
  return '?'
}

const BITS = new Set(['|', '&', '^', '<<', '>>', '>>>'])
// What the short spellings take for granted.
const ADDS = 'two numbers, or a string and something that prints the same in both'
const NOT_EMPTY = 'not an empty list or map, nor NaN'
const NOT_NULL = 'not null, or the catch does the same'
const NOT_UNDEFINED = 'not undefined'
const METHOD = { sort: 'its elements are strings', reverse: 'only the result is used', join: 'no element is null', toString: 'a string, or a number' }
const COMPARES = new Set(['==', '!=', '===', '!==', '<', '>', '<=', '>=', 'in', 'instanceof'])

// Method names the output answers the Groovy way. A GString for a name reaches the object's own method.
const GROOVY_MEANS_OTHERWISE = new Set(['toString', 'join', 'sort', 'reverse', 'find', 'every', 'values', 'indexOf', 'lastIndexOf', 'replaceAll'])
// Names that are a Java class to GroovES, whatever the page has under them.
const JAVA_NAMES = new Set(`Boolean Random Optional Collection List System Integer Long Double Float Character Byte Short Locale Pattern Matcher Arrays Collections
  Objects Iterable Comparable Closure Stream Base64 UUID Exception`.split(/\s+/))
// Objects of the engine that Groovy takes for empty maps.
const NAMESPACES = new Set(['Math', 'JSON', 'Reflect', 'Intl', 'CSS'])
// Calls Groovy scripts answer themselves.
const SCRIPT_METHODS = new Set(['println', 'print', 'printf', 'sprintf', 'use', 'getClass', 'call', 'function', 'nativeJs', 'with', 'sleep'])
const GROOVY_TYPES = new Set(['Object', 'String', 'Number', 'Boolean', 'Map', 'Set', 'Range', 'List', 'Collection', 'Iterable', 'Character', 'Class', 'Entry', 'Comparable', 'Closure', 'Enum'])

export const quote = s => "'" + s.replace(/[\\']/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
  .replace(/[\u0000-\u001f\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + "'"

const quoteCode = s => s.includes('\n') ? "'''" + s.replace(/\\/g, '\\\\').replace(/'''/g, "\\'\\'\\'") + "'''"
  : s.includes("'") && !/["$]/.test(s) ? '"' + s.replace(/\\/g, '\\\\') + '"' : quote(s)

/** The JavaScript of a method as a tree, with its names worked out. */
export function parseMethod(method) {
  const src = `class _ { ${method.isStatic ? 'static ' : ''}m(${method.params.join(', ')}) {${method.body}\n}}`, comments = []
  try {
    const fn = parse(src, { ecmaVersion: 'latest', onComment: comments }).body[0].body.body[0].value
    return { src, fn, comments, names: analyse(fn) }
  } catch (e) {
    throw new Unsupported('not valid JavaScript: ' + e.message.replace(/ \(\d+:\d+\)$/, ''))
  }
}

/**
 * method: { name, params: [names], body, isStatic, typed }   typed: the signature names a return type
 * owner:  { members: Set, methods: Set }                     every member of its class, and those that are methods
 * level:  spot => which spelling, 0 for the shortest; without it every spot is exact
 * Returns { groovy, isVoid, raw: [JavaScript kept], spots: Map of spot => number of spellings, assumes: [{ of, is }] }.
 */
export function convert(method, owner = {}, indent = 8, level = () => Infinity) {
  const members = owner.members ?? new Set(), methods = owner.methods ?? new Set()
  const { src, fn, comments, names } = parseMethod(method)
  const fresh = rename(fn, names, new Set(names.all.filter(b => b.kind === 'param' && b.scope.node === fn)))
  const uses = usesOf(fn)
  const used = new Set()   // every member it names: x.name reads getName() where there is one
  walk(fn, n => { if (n.type === 'MemberExpression' && !n.computed) used.add(n.property.name) })
  const raw = [], spots = new Map(), assumed = new Map(), safe = new Set(), aliases = new Map()
  let depth = 0, comment = 0, trying = false, facts = new Set()

  // ---- where each variable is declared ----

  /** Which spelling a spot gets, of `count`. `is`: what every spelling but the last takes for granted. */
  function choose(n, what, is, count = 2, of = n) {
    const spot = `${what} ${n.start} ${n.end}`, at = Math.min(level(spot), count - 1)
    spots.set(spot, count)
    if (at < count - 1) assumed.set(spot, { of: src.slice(of.start, of.end).replace(/\s+/g, ' '), is })
    return at
  }
  const short = (n, what, is) => choose(n, what, is) === 0

  const inside = (node, outer) => { for (let n = node; n; n = n.parent) if (n === outer) return true; return false }
  const captured = b => b.refs.some(r => r.scope.fn !== b.scope.fn)
  const isDeclaration = b => ['var', 'let', 'const', 'function'].includes(b.kind)

  for (const b of names.all) if (isDeclaration(b)) {
    const d = b.decls[0], isFn = b.kind === 'function'
    b.home = isFn ? d.parent : d.parent.parent
    const first = isFn ? d.start : d.parent.start
    b.hoist = b.decls.length > 1 || b.refs.some(r => r.start < first || !inside(r, b.home)) ||
      (b.kind === 'var' && /^For/.test(b.home.type) && captured(b)) ||   // a loop's own `def` is a new variable each round
      (b.kind === 'var' && inLoop(d, b.scope.node) && (captured(b) || (!d.init && !/^For(In|Of)/.test(b.home.type))))
  }
  for (let again = true; again;) {   // what a hoisted function uses is hoisted above it
    again = false
    for (const f of names.all) if (f.kind === 'function' && f.hoist) for (const b of names.all) {
      if (!isDeclaration(b) || b.hoist || b === f || !b.refs.some(r => f.decls.some(d => inside(r, d)))) continue
      if (f.decls.some(d => inside(b.decls[0], d))) continue
      b.hoist = again = true
    }
  }

  // ---- kinds ----

  // Worked out for all variables together, from "nothing known yet" (null) upwards until nothing changes.
  function kindOfWrites(b) {
    if (b.kind === 'function' || b.kind === 'self') return 'fn'
    if (b.kind === 'param' && RUNS_NOW.has(callerOf(b))) { const i = b.scope.node.params.indexOf(b.refs.find(r => r.parent === b.scope.node)); if (i === 1 && callerOf(b) !== 'reduce' && callerOf(b) !== 'sort' && !b.writes.length) return 'number' }
    if (!isDeclaration(b)) return '?'
    let k = null
    const bare = b.decls.some(d => d.type === 'VariableDeclarator' && !d.init && !/^For(In|Of)/.test(d.parent.parent.type))
    if (bare || (b.hoist && b.kind === 'var')) k = 'undef'
    for (const w of b.writes) {
      const of = w === null || w.type === 'ForOfStatement' ? '?' : w.type === 'ForInStatement' ? 'string'
        : w.type === 'UpdateExpression' ? b.kindIs && (b.kindIs === 'number' ? 'number' : 'number?') : kind(w)
      if (of) k = join(k, of)
    }
    return k
  }
  const callerOf = b => { const c = b.scope.node.parent; return c?.type === 'CallExpression' && c.arguments[0] === b.scope.node ? c.callee.property?.name : null }
  for (let again = true; again;) {
    again = false
    for (const b of names.all) { const k = kindOfWrites(b); if (k !== (b.kindIs ?? null)) { b.kindIs = k; again = true } }
  }
  for (const b of names.all) b.kindIs ??= '?'

  function kind(n) {
    switch (n.type) {
      case 'Literal': return n.regex ? 'regexp' : n.bigint ? '?' : n.value === null ? 'null' : typeof n.value
      case 'TemplateLiteral': return 'string'
      case 'Identifier':
        if (n.binding) return n.binding.kindIs === undefined ? null : n.binding.kindIs
        return n.name === 'undefined' ? 'undef' : n.name === 'NaN' ? 'number?' : NAMESPACES.has(n.name) ? 'object' : PRESENT.has(n.name) ? 'host' : HOLDS[n.name] === 'number' ? 'number' : '?'
      case 'ThisExpression': return 'host'
      case 'FunctionExpression': case 'ArrowFunctionExpression': case 'ClassExpression': return 'fn'
      case 'ObjectExpression': return 'object'
      case 'ArrayExpression': return 'array'
      case 'UnaryExpression': return { '!': 'boolean', delete: 'boolean', typeof: 'string', void: 'undef' }[n.operator] ?? (kind(n.argument) === 'number' ? 'number' : 'number?')
      case 'UpdateExpression': return kind(n.argument) === 'number' ? 'number' : 'number?'
      case 'SequenceExpression': return kind(n.expressions.at(-1))
      case 'ConditionalExpression': return join(kind(n.consequent), kind(n.alternate))
      case 'AssignmentExpression': return n.operator === '=' ? kind(n.right) : /^(\|\||&&|\?\?)=$/.test(n.operator) ? '?' : arithmetic(n.operator.slice(0, -1), kind(n.left), kind(n.right))
      case 'BinaryExpression': return COMPARES.has(n.operator) ? 'boolean' : arithmetic(n.operator, kind(n.left), kind(n.right))
      case 'LogicalExpression': {
        const l = kind(n.left), r = kind(n.right)
        if (!l || !r) return l ?? r
        if (n.operator === '&&') return l === r ? l : '?'
        return join(/string|^null$|^undef$/.test(l) && /string/.test(r) ? 'string' : l, r)
      }
      case 'MemberExpression': {
        const p = n.computed ? null : n.property.name
        return p === 'length' ? 'number' : LOCATION.has(p) && lastName(n.object) === 'location' ? 'string' : p && Object.hasOwn(HOLDS, p) ? HOLDS[p] : '?'
      }
      case 'NewExpression': return { Array: 'array', Object: 'object', Set: 'set', Map: 'map', RegExp: 'regexp' }[n.callee.name] ?? 'host'
      case 'CallExpression': return kindOfCall(n)
      case 'ChainExpression': return '?'
      default: return '?'
    }
  }

  function arithmetic(op, l, r) {
    if (BITS.has(op)) return 'number'
    if (op === '+') {
      if (l === 'string' || r === 'string') return 'string'
      if (!l || !r) return null
      return l === 'number' && r === 'number' ? 'number' : /^number/.test(l) && /^number/.test(r) ? 'number?' : '?'
    }
    return /[-*]/.test(op) && l === 'number' && r === 'number' ? 'number' : 'number?'
  }

  function kindOfCall(n) {
    const c = n.callee
    if (c.type === 'Identifier' && !c.binding) {
      return { String: 'string', Number: 'number?', parseInt: 'number?', parseFloat: 'number?', Boolean: 'boolean', isNaN: 'boolean', isFinite: 'boolean',
        encodeURIComponent: 'string', encodeURI: 'string', decodeURIComponent: 'string', btoa: 'string', atob: 'string' }[c.name] ?? '?'
    }
    if (c.type !== 'MemberExpression' || c.computed) return '?'
    const name = c.property.name, on = kind(c.object)
    if (c.object.name === 'Math') return name === 'random' ? 'number' : 'number?'
    if (c.object.name === 'JSON') return name === 'stringify' ? '~string' : '?'
    if (name === 'slice' || name === 'concat') return on === 'string' || on === 'array' ? on : '?'
    if (name === 'values' || name === 'keys' || name === 'entries') return c.object.name === 'Object' ? 'array' : 'host'
    const k = Object.hasOwn(RETURNS, name) ? RETURNS[name] : null
    return k === 'int' ? 'number' : k === 'date' ? 'number?' : k === 'object' ? 'host' : k ?? '?'
  }

  // ---- what cannot be null, for code whose TypeError is caught ----

  function path(n) {
    if (n.type === 'Identifier') return n.binding ? n.binding.out : 'global ' + n.name
    if (n.type === 'ThisExpression') return 'this'
    if (n.type === 'MemberExpression' && !n.computed) { const p = path(n.object); return p && p + '.' + n.property.name }
    return null
  }
  const optional = n => n.optional || (n.object && optional(n.object)) || (n.callee && optional(n.callee)) || n.type === 'ChainExpression'
  const builtIn = n => n.type === 'MemberExpression' ? builtIn(n.object) : n.type === 'Identifier' && !n.binding && !members.has(n.name) && /^(Array|Object|String|Function|Number|Math|JSON|Promise)$/.test(n.name)
  const mayBeNull = n => !builtIn(n) && !NEVER_NULL.has(kind(n)) && !facts.has(path(n)) && !optional(n)
  function forget(target) {
    const p = path(target)
    if (p) for (const f of [...facts]) if (f === p || f.startsWith(p + '.')) facts.delete(f)
  }
  /** The paths that are not null when `n` is true (or false). */
  function known(n, when) {
    if (n.type === 'UnaryExpression' && n.operator === '!') return known(n.argument, !when)
    if (n.type === 'LogicalExpression') return (n.operator === '&&') === when && n.operator !== '??' ? [...known(n.left, when), ...known(n.right, when)] : []
    const parts = m => { const out = []; for (let x = m; x?.type === 'MemberExpression'; x = x.object) out.push(path(x.object)); return out }
    if (n.type === 'BinaryExpression') {
      const nul = [n.left, n.right].find(x => /^(null|undef)$/.test(kind(x))), other = nul === n.left ? n.right : n.left
      const equal = /^===?$/.test(n.operator)
      if (nul && /^[!=]=$/.test(n.operator) && equal !== when) return [path(other)]
      if (!nul && n.operator === '===' && when && n.left.type === 'UnaryExpression' && n.left.operator === 'typeof' && !/undefined|object/.test(n.right.value)) return [path(n.left.argument)]
      if (!nul && equal && when) return PRIMITIVE.has(kind(n.right)) ? [path(n.left)] : []
      if (n.operator === 'instanceof' && when) return [path(n.left)]
      return []
    }
    return when ? [path(n), ...parts(n)] : []
  }
  const learn = paths => paths.forEach(p => p && facts.add(p))
  function branch(paths, run) {
    const before = facts
    facts = new Set(before)
    learn(paths)
    try { return run() } finally { facts = before }
  }

  // ---- JavaScript kept as it is ----

  const mine = uses.of({ type: 'ThisExpression' }).props   // what it reads or writes of `this`, declared or not: GroovES finds those before a global

  /** The function whose `this` an expression sees, and whether an arrow function is between. */
  function thisOwner(n) {
    let arrow = false
    for (n = n.parent; n; n = n.parent) if (isFunction(n)) { if (n.type !== 'ArrowFunctionExpression') return { fn: n, arrow }; arrow = true }
  }
  function thisText(n) {
    // A native method is bound to its object when that is made; `this` in Groovy is whatever it is called on.
    const { fn: f, arrow } = thisOwner(n), bound = f === fn && !method.isStatic
    const p = n.parent, unknownCall = p.type === 'MemberExpression' && p.object === n && p.parent.type === 'CallExpression' && p.parent.callee === p && !(f === fn && methods.has(p.property.name))
    if (!bound && !arrow && !aliases.has(f) && !unknownCall) return 'this'
    if (!aliases.has(f)) {
      aliases.set(f, { name: aliases.size || names.globals.has('self') || names.all.some(b => b.out === 'self') ? fresh('self') : 'self', value: bound ? "nativeJs('_self')" : 'this' })
    }
    return aliases.get(f).name
  }

  function contains(n, test) { let yes = false; walk(n, x => { if (yes) return false; if (test(x)) yes = true }); return yes }
  const waits = n => { let yes = false; walk(n, x => { if (x !== n && isFunction(x)) return false; if (/^(Await|Yield)Expression$/.test(x.type)) yes = true }); return yes }

  function rawSource(n) {
    const edits = []
    walk(n, x => {
      if (x.type === 'Identifier' && x.binding && x.binding.kind !== 'self' && x.binding.out !== x.name) {
        const short = x.parent.type === 'Property' && x.parent.shorthand
        edits.push([x.start, x.end, short ? `${x.name}: ${x.binding.out}` : x.binding.out])
      } else if (x.type === 'ThisExpression' && inside(thisOwner(x).fn, n) === false) edits.push([x.start, x.end, thisText(x)])
    })
    comments.forEach(c => { if (c.start >= n.start && c.end <= n.end) edits.push([c.start, c.end, '']) })
    let out = '', at = n.start
    for (const [from, to, text] of edits.sort((a, b) => a[0] - b[0])) { out += src.slice(at, from) + text; at = to }
    return (out + src.slice(at, n.end)).replace(/[ \t]+$/gm, '').replace(/\n\s*\n/g, '\n')
  }

  function native(n) {
    if (waits(n)) throw new Unsupported('await inside an expression with no Groovy form')
    if (contains(n, x => x.type === 'Super')) throw new Unsupported('super')
    if (contains(n, x => x.name === 'arguments' && x.type === 'Identifier' && !x.binding)) {
      for (let p = n; p !== fn; p = p.parent) if (p.type === 'ArrowFunctionExpression') throw new Unsupported('arguments inside an arrow function')
    }
    const code = rawSource(n)
    raw.push(code)
    return [`nativeJs(${quoteCode(code)})`, true]
  }

  // ---- expressions: each returns [text, whether it needs no parentheses as an operand] ----

  const E = n => X(n)[0]
  const P = n => { const [t, plain] = X(n); return plain ? t : `(${t})` }

  /** Throws where `n` is null. Reading on from null gives null, so one check at the end does for a whole chain. */
  function required(n) {
    const before = trying, words = src.slice(n.start, n.end)
    for (let x = n; ; x = x.object ?? x.callee) {
      if (/^(Identifier|ThisExpression)$/.test(x.type)) { trying = false; break }
      if (!(x.type === 'MemberExpression' && (!x.computed || simple(x.property))) && !(x.type === 'CallExpression' && x.arguments.every(simple))) break
    }
    const t = E(n)
    trying = before
    return trying === 'read' ? `Objects.requireNonNull(${t}, ${quote((/^[\w.$()[\]]{1,40}$/.test(words) ? words : 'value') + ' is null')})` : `Objects.requireNonNull(${t})`
  }

  /** An object about to be read: where a TypeError is caught, null has to throw one as it does in JavaScript. */
  function receiver(n) {
    if (n.type === 'Identifier' && !n.binding && JAVA_NAMES.has(n.name)) return 'globalThis.' + n.name
    if (safe.has(n) || (n.parent.optional && n.parent.object === n)) return P(n)
    const guard = trying && mayBeNull(n) && !short(n, 'guard', NOT_NULL), t = guard ? required(n) : P(n), p = path(n)
    if (p) facts.add(p)
    return t
  }

  const simple = n => n.type === 'Identifier' || n.type === 'ThisExpression' || (n.type === 'Literal' && !n.regex) || (n.type === 'MemberExpression' && (!n.computed || simple(n.property)) && simple(n.object))

  /** `n`, or with `not` its opposite, where only its truth matters. The third part: it is a comparison, which needs no parentheses beside && and ||. */
  function truth(n, not = false) {
    if (n.type === 'LogicalExpression' && n.operator !== '??') {
      if (not) return [`!(${T(n)})`, true]
      const side = x => { const [t, plain, compares] = truth(x); return plain || compares || (x.type === 'LogicalExpression' && x.operator === n.operator) || /Binary/.test(x.type) ? t : `(${t})` }
      const l = side(n.left)
      return [`${l} ${n.operator} ${branch(known(n.left, n.operator === '&&'), () => side(n.right))}`, false]
    }
    if (n.type === 'UnaryExpression' && n.operator === '!') return truth(n.argument, !not)
    const match = matches(n)
    if (match) return not ? [`!(${match})`, true] : [match, false, true]
    const [t, plain] = X(n), p = plain ? t : `(${t})`
    const at = TRUTH_IS_THE_SAME.has(kind(n)) ? 0 : choose(n, 'truth', NOT_EMPTY, 3)
    if (at === 0) return not ? ['!' + p, true] : [t, plain]
    return at === 1 ? [`${p} ${not ? '==' : '!='} null`, false, true] : [`${not ? '!' : ''}Boolean(${t})`, true]
  }
  const T = (n, not) => truth(n, not)[0]

  /** `inside`: the brackets of "${ }" are around it. */
  function text(n, inside) {
    if (TEXT_IS_THE_SAME.has(kind(n)) || short(n, 'text', 'not a list, a map or a Date')) return inside ? E(n) : P(n)
    return `String(${E(n)})`
  }
  const number = n => /^number/.test(kind(n)) || short(n, 'number', 'a number') ? P(n) : `Number(${E(n)})`

  // ---- regular expressions ----

  /** The pattern as Groovy text with its flags in front, or null where the output would not make the same RegExp of it. */
  function pattern({ pattern, flags }) {
    const own = flags.replace('g', '')
    if (/[^ims]/.test(own) || /\\[pPhAzZQR]|\(\?[a-zA-Z>]|[*+?}]\+/.test(pattern)) return null
    const all = (own && `(?${own})`) + pattern
    const slashy = /^[=*]|[\n\r]|\$[\w{(]|\\$/.test(all) ? null : all.replace(/\\[^]|\//g, m => m === '/' ? '\\/' : m)
    return slashy ? `/${slashy}/` : quote(all)
  }

  /** `/x/.test(a)` where only its truth matters. */
  function matches(n) {
    const c = n.callee, at = n.type === 'CallExpression' && c.type === 'MemberExpression' && c.property.name === 'test' && c.object.regex && !/[gy]/.test(c.object.regex.flags) && pattern(c.object.regex)
    return at && n.arguments.length === 1 ? `${P(n.arguments[0])} =~ ${at}` : null
  }

  function lastName(n) {
    const from = n.type === 'Identifier' && n.binding?.writes.length === 1 ? n.binding.writes[0] : null
    return n.type === 'MemberExpression' && !n.computed ? n.property.name : from?.type === 'MemberExpression' ? lastName(from) : n.name
  }
  const isStyle = n => /^style$/i.test(lastName(n) ?? '')

  /** Whether null and undefined are told apart in what becomes of this value: 1 + undefined is NaN, 1 + null is 1. */
  function strict(n, seen = new Set()) {
    const p = n.parent
    if (p.type === 'BinaryExpression' && !/^[!=]/.test(p.operator) || p.type === 'TemplateLiteral' || (p.type === 'UnaryExpression' && /^[-+]$/.test(p.operator)) || (p.type === 'AssignmentExpression' && p.right === n && p.operator !== '=')) return true
    if (/^(Call|New)Expression$/.test(p.type) && p.callee !== n && /^(Number|String|Date|isNaN|isFinite|encodeURI|encodeURIComponent|decodeURIComponent|Math)$/.test(p.callee.name ?? p.callee.object?.name)) return true
    if (/^(Conditional|Logical)Expression$/.test(p.type) && p.test !== n) return strict(p, seen)
    if (used.has('stringify') && ((p.type === 'AssignmentExpression' && p.right === n && p.left.type === 'MemberExpression') || p.type === 'Property' || p.type === 'ArrayExpression')) return true   // JSON keeps null and drops undefined
    if (p.type === 'BinaryExpression' && /^[!=]==$/.test(p.operator)) { const other = p.left === n ? p.right : p.left; return /^(null|undef)$/.test(kind(other)) || (other.type === 'MemberExpression' && other.computed && kind(other) === '?') }
    if (p.type === 'UnaryExpression' && p.operator === 'typeof') return true
    const b = p.type === 'VariableDeclarator' && p.init === n && p.id.type === 'Identifier' ? p.id.binding : p.type === 'AssignmentExpression' && p.right === n && p.left.binding
    if (!b || seen.has(b)) return false
    seen.add(b)
    return b.refs.some(r => strict(r, seen))
  }

  function memberName(name, own, write) {
    const cap = name[0].toUpperCase() + name.slice(1)
    const has = m => used.has(m) || (own && methods.has(m)), accessor = write ? has('set' + cap) : has('get' + cap) || has('is' + cap)
    if (name === 'class' || name === 'metaClass' || accessor) return `"\${${quote(name)}}"`
    return /^[A-Za-z_$][\w$]*$/.test(name) ? name : quote(name)
  }

  /** `this.count` of an instance method can be written `count`, unless a variable has that name. */
  const bare = n => n.type === 'MemberExpression' && !n.computed && n.object.type === 'ThisExpression' && !method.isStatic && thisOwner(n).fn === fn &&
    members.has(n.property.name) && !GROOVY_WORDS.has(n.property.name) && !names.globals.has(n.property.name) && !names.all.some(b => b.out === n.property.name)

  const isSelf = n => n.type === 'ThisExpression' || (n.type === 'Identifier' && n.binding?.writes.length === 1 && n.binding.writes[0]?.type === 'ThisExpression')

  /** Is it a list to this method? Then a property read reads it of every element. */
  const isList = n => { const u = uses.of(n); return !!(u.arr || u.list) || kind(n) === 'array' }
  const LIST_HAS = /^(length|\d+)$/

  function member(n, write = false) {
    if (n.object.type === 'Super') throw new Unsupported('super')
    if (n.property.type === 'PrivateIdentifier') throw new Unsupported('a private field')
    if (bare(n)) return n.property.name
    const o = receiver(n.object), maybe = n.optional || safe.has(n.object), dot = maybe ? '?.' : '.'
    if (!n.computed) {
      if ((write && isStyle(n.object) && !/^[a-z]+$/.test(n.property.name)) || (!write && isList(n.object) && !LIST_HAS.test(n.property.name) && !short(n, 'member', 'not read from a list'))) return `${o}${dot}"\${${quote(n.property.name)}}"`   // the output calls style.setProperty('fontSize', ...), which knows only font-size
      return o + dot + memberName(n.property.name, isSelf(n.object), write)
    }
    if (n.optional) return native(n)[0]
    if (n.property.type === 'Literal' && typeof n.property.value === 'string' && /^[A-Za-z_$][\w$]*$/.test(n.property.value) && !isStyle(n.object)) return `${o}.${memberName(n.property.value, isSelf(n.object), write)}`
    if (isStyle(n.object) || (!write && strict(n) && !short(n, 'element', NOT_UNDEFINED))) return `${o}${dot}"\${${E(n.property)}}"`
    return `${o}${maybe ? '?' : ''}[${E(n.property)}]`
  }

  const argList = (list, how = {}) => list.map(a => a.type === 'SpreadElement' ? '*' + P(a.argument) : (isFunction(a) && closure(a, how)) || E(a))
  const args = (list, how) => argList(list, how).join(', ')

  /** `f(1, { ... })` with the closure outside the parentheses, as Groovy writes it. */
  function calling(f, nodes, texts = argList(nodes)) {
    const last = texts.at(-1)
    if (nodes.filter(isFunction).length !== 1 || !isFunction(nodes.at(-1)) || !last.startsWith('{')) return `${f}(${texts.join(', ')})`
    return `${f}${texts.length > 1 ? `(${texts.slice(0, -1).join(', ')})` : ''} ${last}`
  }

  function name(n) {
    if (n.binding) return [n.binding.out, true]
    if (['undefined', 'NaN', 'Infinity', 'arguments'].includes(n.name)) return native(n)
    const callee = n.parent.type === 'CallExpression' && n.parent.callee === n, object = n.parent.type === 'MemberExpression' && n.parent.object === n
    if (members.has(n.name) || mine.has(n.name) || (callee && SCRIPT_METHODS.has(n.name))) return GLOBALS.has(n.name) || SCRIPT_METHODS.has(n.name) ? ['globalThis.' + n.name, true] : native(n)
    if (JAVA_NAMES.has(n.name) || (HIDDEN_IN_HANDLERS.has(n.name) && thisOwner(n).fn !== fn)) return ['globalThis.' + n.name, true]
    return GROOVY_WORDS.has(n.name) || n.name === 'it' ? native(n) : [n.name, true]
  }

  const returnsOnly = (f, what) => { const n = f.body.type !== 'BlockStatement' ? f.body : f.body.body.length === 1 && f.body.body[0].type === 'ReturnStatement' && f.body.body[0].argument; return !!n && kind(n) === what }
  const returnsBoolean = f => isFunction(f) && returnsOnly(f, 'boolean')

  function call(n) {
    const c = n.callee
    if (n.optional) return native(n)
    if (c.type === 'Super') throw new Unsupported('super')
    if (c.type === 'Identifier' && !c.binding && c.name === 'Boolean' && !members.has('Boolean')) return [`Boolean(${args(n.arguments)})`, true]
    if (c.type === 'Identifier') { const f = E(c); return /^\w+(\.\w+)?$/.test(f) ? [calling(f, n.arguments, argList(n.arguments, { now: !!c.binding, drops: DROPS_RESULT.has(c.name) })), true] : native(n) }
    if (isFunction(c)) { const f = closure(c, { now: true }); return f && (c.params.length < 2 || n.arguments.length !== 1) ? [`(${f})(${args(n.arguments)})`, true] : native(n) }
    // A closure called with one list may take it apart
    if (c.type === 'CallExpression') return [n.arguments.length === 1 && !PRIMITIVE.has(kind(n.arguments[0])) ? `Reflect.apply(${E(c)}, null, [${args(n.arguments)}])` : `${E(c)}(${args(n.arguments)})`, true]
    if (c.type !== 'MemberExpression') return native(n)
    if (c.computed) {
      const o = receiver(c.object)
      const list = n.arguments.length === 1 && kind(n.arguments[0]) === 'array'
      if (!c.optional && !safe.has(c.object) && !list && short(n, 'element', 'the function does not use `this`, nor gets a list')) return [`${o}[${E(c.property)}](${args(n.arguments)})`, true]
      return [`${o}${c.optional || safe.has(c.object) ? '?.' : '.'}"\${${E(c.property)}}"(${args(n.arguments)})`, true]
    }
    const m = c.property.name, a = n.arguments, on = kind(c.object), dot = c.optional || safe.has(c.object) ? '?.' : '.'
    if (bare(c) && methods.has(m) && !SCRIPT_METHODS.has(m)) return [calling(m, a), true]
    const known = c.object.type === 'Identifier' && !c.object.binding && /^(Math|JSON|Object|Array|Date|Number|String|Reflect|Promise)$/.test(c.object.name)
    if (known) return [`${c.object.name}.${memberName(m)}(${args(a)})`, true]

    if (/^toLocale\w*String$/.test(m) && a[0]?.name === 'undefined') return [`${receiver(c.object)}${dot}${m}(${['[]', ...argList(a.slice(1))].join(', ')})`, true]   // null is no locale
    const own = matches(n)
    if (own) return [`(${own}).find()`, true]
    const at = a[0]?.regex && pattern(a[0].regex), groups = at ? new RegExp(a[0].regex.pattern + '|').exec('').length - 1 : 0
    if (m === 'split' && a.length) {
      // -1 keeps empty fields at the end, as JavaScript does
      if (a.length === 1 && at && !/[ims]/.test(a[0].regex.flags)) return [`${receiver(c.object)}${dot}split(${at}, -1)`, true]
      const plain = a[0].type === 'Literal' && typeof a[0].value === 'string' && !/\\|\[|\(|[^|+*.?^$][+*?]|[^|]\|[^|]/.test(a[0].value)
      return a.length === 1 && (plain || kind(a[0]) === 'regexp') ? [`${receiver(c.object)}${dot}split(${E(a[0])}, -1)`, true] : native(n)
    }
    if (m === 'replace' && a.length === 2) {
      const what = at ?? (a[0].type === 'Literal' && typeof a[0].value === 'string' ? pattern({ pattern: a[0].value.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), flags: '' }) : null), by = a[1]
      const to = by.type === 'Literal' && typeof by.value === 'string' ? !/\\|\$(?!\d)/.test(by.value) : isFunction(by) && !by.async && by.params.every(x => x.type === 'Identifier') && by.params.length <= groups + 1 && (!groups || by.params.length > 1)
      if (what && to && (!isFunction(by) || returnsOnly(by, 'string') || short(by, 'text', 'it returns text or a number'))) return [calling(`${receiver(c.object)}${dot}${a[0].regex?.flags.includes('g') ? 'replaceAll' : 'replaceFirst'}`, a, [/^\/[\w &;:,-]+\/$/.test(what) ? quote(what.slice(1, -1)) : what, ...argList([by])]), true]
      // Groovy replaces every match of a string, JavaScript the first
      if (kind(a[0]) !== 'regexp') return a[0].type === 'Literal' ? [calling(`${receiver(c.object)}${dot}replace`, a, [what ? '~' + what.replace(/^'|'$/g, '/') : native(a[0])[0], ...argList([by])]), true] : native(n)
    }
    if ((m === 'call' || m === 'apply') && a.length) {
      if (a.some(x => x.type === 'SpreadElement')) return native(n)
      // [].slice.call(x): a method borrowed for something that has none
      const from = m === 'call' && c.object.type === 'MemberExpression' && !c.object.computed && c.object, lender = from && (from.object.type === 'ArrayExpression' && !from.object.elements.length ? 'Array' : from.object.type === 'MemberExpression' && from.object.property.name === 'prototype' && from.object.object.name)
      if (lender === 'Array' && short(n, 'gaps', 'a list without gaps')) return [from.property.name === 'slice' && a.length === 1 ? `Array.from(${E(a[0])})` : calling(`Array.from(${E(a[0])}).${memberName(from.property.name)}`, a.slice(1)), true]
      if (lender === 'Object' && from.property.name === 'hasOwnProperty' && short(n, 'own', 'an object with the usual methods')) return [`${P(a[0])}.hasOwnProperty(${args(a.slice(1))})`, true]
      if (m === 'call') return [`Reflect.apply(${E(c.object)}, ${E(a[0])}, [${args(a.slice(1))}])`, true]
      return a.length === 2 && kind(a[1]) === 'array' ? [`Reflect.apply(${E(c.object)}, ${E(a[0])}, ${E(a[1])})`, true] : native(n)
    }
    if (on === 'set' && m === 'add' && !PRIMITIVE.has(kind(a[0]))) return native(n)   // a Groovy set compares by value

    const same = !GROOVY_MEANS_OTHERWISE.has(m) ||
      (/ndexOf$/.test(m) && (on === 'string' || (a[0]?.type === 'Literal' && typeof a[0].value === 'string' && isNaN(a[0].value)))) ||
      (m === 'find' && a.length === 1 && returnsBoolean(a[0])) ||
      (m === 'sort' && a.length === 1 && isFunction(a[0]) && a[0].params.length === 2) ||
      (m === 'toString' && !a.length && PRIMITIVE.has(on))
    // An argument to toString, a radix, only reaches the object's own method: the Groovy way drops it.
    const o = receiver(c.object), called = same || !(m === 'toString' && a.length) && short(n, 'method', METHOD[m] ?? 'a string, or its elements compare by value') ? memberName(m) : `"\${${quote(m)}}"`
    const chain = m === 'then' && (a.length > 1 || hasCatch(n)), last = /^(then|catch|finally)$/.test(m) && n.parent.type === 'ExpressionStatement'
    return [calling(`${o}${dot}${called}`, a, argList(a, { drops: last || DROPS_RESULT.has(m), now: RUNS_NOW.has(m), caught: chain })), true]
  }

  function hasCatch(n) {
    for (let p = n.parent; p?.type === 'MemberExpression' && p.parent.type === 'CallExpression'; p = p.parent.parent) if (p.property.name === 'catch' || (p.property.name === 'then' && p.parent.arguments.length > 1)) return true
    return false
  }

  function object(n) {
    if (!n.properties.length) return ['[:]', true]
    if (n.properties.some(p => p.kind && p.kind !== 'init')) return native(n)
    const wide = src.slice(n.start, n.end).includes('\n') && n.properties.length > 1
    if (wide) depth++
    const entries = n.properties.map(p => {
      if (p.type === 'SpreadElement') return '*: ' + P(p.argument)
      const key = p.computed ? `"\${${E(p.key)}}"` : (k => /^[A-Za-z_]\w*$/.test(k) && !GROOVY_WORDS.has(k) ? k : quote(k))(p.key.name ?? String(p.key.value))
      return `${key}: ${E(p.value)}`
    })
    if (wide) depth--
    return [wide ? `[\n${entries.map(e => pad(depth + 1) + e).join(',\n')}\n${pad(depth)}]` : `[${entries.join(', ')}]`, true]
  }

  /** The objects `a && a.b.c` tests and then reads, when it can be a?.b.c. */
  function testedFirst(test, read) {
    const tested = [], nodes = []
    const all = x => x.type === 'LogicalExpression' && x.operator === '&&' ? all(x.left) && all(x.right) : simple(x) && path(x) && !PRIMITIVE.has(kind(x)) && tested.push(path(x))
    if (!/^(Member|Call)Expression$/.test(read.type) || !all(test)) return null
    for (let x = read; x; x = x.type === 'CallExpression' ? x.callee : x.object) if (x.parent.type === 'MemberExpression' && x.parent.object === x && x !== read && tested.includes(path(x))) nodes.push(x)
    return tested.every(p => nodes.some(x => path(x) === p)) ? nodes : null
  }
  function safely(nodes, read) {
    nodes.forEach(x => safe.add(x))
    try { return E(read) } finally { nodes.forEach(x => safe.delete(x)) }
  }

  /** How `n`, an && or || whose value is used, is written: 0 is a ?: b, a?.b or a ? b : null; 1 tests for null; 2 is exact. */
  const logicAt = n => n.operator === '||' && TRUTH_IS_THE_SAME.has(kind(n.left)) ? 0 : choose(n, 'value', n.operator === '||' ? NOT_EMPTY : 'an object or null, or only its truth is used', 3, n.operator === '||' ? n.left : n)

  function logical(n) {
    const l = n.left, r = n.right, or = n.operator === '||'
    if (n.operator === '??') return simple(l) ? [`${P(l)} != null ? ${P(l)} : ${P(r)}`, false] : native(n)
    if (kind(l) === 'boolean' && kind(r) === 'boolean') return truth(n)
    const right = () => branch(known(l, !or), () => P(r)), test = () => { const [t, plain] = truth(l); return plain ? t : `(${t})` }
    if (!or && kind(l) === 'boolean') return [`${test()} ? ${right()} : false`, false]
    const at = logicAt(n)
    if (at === 0) {
      if (or) return [`${l.type === 'LogicalExpression' && l.operator === '||' && logicAt(l) === 0 ? E(l) : P(l)} ?: ${right()}`, false]
      const nodes = testedFirst(l, r)
      return nodes ? [safely(nodes, r), true] : [`${test()} ? ${right()} : null`, false]
    }
    if (simple(l)) {
      const a = P(l), t = at === 1 ? `${a} != null` : TRUTH_IS_THE_SAME.has(kind(l)) ? a : `Boolean(${E(l)})`, b = right()
      return [or ? `${t} ? ${a} : ${b}` : `${t} ? ${b} : ${a}`, false]
    }
    if (contains(n, isFunction) && !waits(n) && !contains(n, x => x.type === 'ThisExpression')) {
      const v = fresh('v'), test = TRUTH_IS_THE_SAME.has(kind(l)) ? v : `Boolean(${v})`
      return [`({ ${v} -> ${or ? `${test} ? ${v} : ${P(r)}` : `${test} ? ${P(r)} : ${v}`} })(${E(l)})`, true]
    }
    return native(n)
  }

  /** Does an exact && or || need statements of its own, because its left side may be worked out only once? */
  const takenApart = n => n.type === 'LogicalExpression' && n.operator !== '??' && !simple(n.left) && !waits(n.right) && kind(n.left) !== 'boolean' && logicAt(n) > 0

  function binary(n) {
    const { operator: op, left: l, right: r } = n, kl = kind(l), kr = kind(r)
    const wrap = x => { const t = P(x); return /^(Assignment|Conditional|Logical|Arrow)/.test(x.type) && !t.startsWith('(') ? `(${t})` : t }
    if (op === 'in') return [`Reflect.has(${E(r)}, ${E(l)})`, true]
    if (op === 'instanceof') return r.type === 'Identifier' && !GROOVY_TYPES.has(r.name) && !r.binding && !members.has(r.name) ? [`${P(l)} instanceof ${r.name}`, false] : native(n)
    if (/^[!=]==?$/.test(op)) {
      if (l.type === 'UnaryExpression' && l.operator === 'typeof') {
        const type = { string: 'String', number: 'Number', boolean: 'Boolean', function: 'Closure' }[r.value], x = l.argument
        if (x.type === 'Identifier' && !x.binding && !members.has(x.name)) return native(n)
        if (r.value === 'undefined' && short(n, 'typeof', 'null counts as undefined')) return [`${P(x)} ${op.slice(0, 2)} null`, false]
        if (!type || (x.type === 'MemberExpression' && mayBeNull(x.object) && !trying && !short(n, 'typeof', 'what it is read from is not null'))) return native(n)
        return [`${P(x)} ${op.startsWith('=') ? '' : '!'}instanceof ${type}`, false]
      }
      if (kl === 'undef' || kr === 'undef') return op.length === 3 && !short(n, 'undefined', 'null counts as undefined') ? native(n) : [`${P(l.name === 'undefined' ? r : l)} ${op.slice(0, 2)} null`, false]
      if (op.length === 3) return l.type === 'AssignmentExpression' || r.type === 'AssignmentExpression' ? native(n) : [`${wrap(l)} ${op} ${wrap(r)}`, false]
      return PRIMITIVE.has(kl) || PRIMITIVE.has(kr) || short(n, 'equal', 'neither is a list, a map or a Date') ? [`${wrap(l)} ${op} ${wrap(r)}`, false] : native(n)
    }
    if (COMPARES.has(op)) {
      const literal = [l, r].some(x => x.type === 'Literal' && typeof x.value === 'number'), numeric = /^number/.test(kl) || /^number/.test(kr)
      if (literal || (kl === 'string' && kr === 'string')) return [`${wrap(l)} ${op} ${wrap(r)}`, false]
      if (numeric) return [`${number(l)} ${op} ${number(r)}`, false]   // next to a number, JavaScript makes the other one a number too
      return short(n, 'compare', 'two numbers, or two strings') ? [`${wrap(l)} ${op} ${wrap(r)}`, false] : native(n)
    }
    if (op === '+') {
      const left = l.type === 'BinaryExpression' && l.operator === '+'
      if (kl === 'string' || kr === 'string') { const a = left && kl === 'string' ? E(l) : text(l); return [`${a} + ${text(r)}`, false] }
      if (/^number/.test(kl) && /^number/.test(kr)) return [`${left ? E(l) : wrap(l)} + ${wrap(r)}`, false]
      return short(n, 'add', ADDS) ? [`${left ? E(l) : wrap(l)} + ${wrap(r)}`, false] : native(n)
    }
    if (op === '**') return [`Math.pow(${E(l)}, ${E(r)})`, true]
    return [`${op === '>>>' ? wrap(l) : number(l)} ${op} ${BITS.has(op) ? wrap(r) : number(r)}`, false]
  }

  function assign(n) {
    const { left: l, right: r, operator: op } = n
    if (/Pattern$/.test(l.type)) throw new Unsupported('assignment to a pattern')
    if (l.type === 'Identifier' && !l.binding && (members.has(l.name) || GROOVY_WORDS.has(l.name))) {
      if (op === '=' && GLOBALS.has(l.name)) return [`globalThis.${l.name} = ${E(r)}`, false]
      return native(n)
    }
    const target = () => l.type === 'Identifier' ? l.binding?.out ?? l.name : member(l, true)
    if (op === '=') {
      const t = target(), v = E(r)
      forget(l)
      if (NEVER_NULL.has(kind(r)) || (path(r) && facts.has(path(r)))) learn([path(l)])
      return [`${t} = ${v}`, false]
    }
    const base = op.slice(0, -1)
    if (/^(\|\||&&|\?\?)$/.test(base) || (l.type === 'MemberExpression' && isStyle(l.object))) return native(n)
    if (base === '+') {
      const kl = kind(l), kr = kind(r)
      if (kl === 'string') return [`${target()} += ${text(r)}`, false]
      if (/^number/.test(kl) && /^number/.test(kr)) return [`${target()} += ${E(r)}`, false]
      if (kr === 'string' && simple(l)) return [`${target()} = ${binary({ ...n, type: 'BinaryExpression', operator: '+' })[0]}`, false]
      return short(n, 'add', ADDS) ? [`${target()} += ${E(r)}`, false] : native(n)
    }
    if (/^number/.test(kind(l)) && !BITS.has(base)) return [`${target()} ${op} ${number(r)}`, false]
    if (!simple(l)) return native(n)
    return [`${target()} = ${binary({ ...n, type: 'BinaryExpression', operator: base })[0]}`, false]
  }

  function X(n) {
    switch (n.type) {
      case 'Identifier': return name(n)
      case 'ThisExpression': return n.parent.type === 'VariableDeclarator' && !method.isStatic && thisOwner(n).fn === fn ? ["nativeJs('_self')", true] : [thisText(n), true]
      case 'Literal':
        if (n.regex) { const at = !n.regex.flags.includes('g') && pattern(n.regex); if (at) return ['~' + at, false] }
        if (n.regex) return [`new RegExp(${quote(n.regex.pattern)}${n.regex.flags ? `, '${n.regex.flags}'` : ''})`, true]
        if (n.bigint) return native(n)
        return [typeof n.value === 'string' ? quote(n.value) : String(n.value), true]
      case 'TemplateLiteral': {
        if (!n.expressions.length) return [quote(n.quasis[0].value.cooked), true]
        const parts = n.expressions.map(x => text(x, true))
        if (parts.some(p => /[\n"]/.test(p))) return [n.quasis.flatMap((q, i) => [q.value.cooked || !i ? quote(q.value.cooked) : null, n.expressions[i] && (/^\w+$/.test(parts[i]) ? parts[i] : `(${parts[i]})`)]).filter(Boolean).join(' + '), false]
        const chars = s => quote(s).slice(1, -1).replace(/\\'/g, "'").replace(/["$]/g, '\\$&')
        return ['"' + n.quasis.map((q, i) => chars(q.value.cooked) + (i < parts.length ? `\${${parts[i]}}` : '')).join('') + '"', true]
      }
      case 'ArrayExpression': return n.elements.includes(null) ? native(n) : [`[${args(n.elements)}]`, true]
      case 'ObjectExpression': return object(n)
      case 'FunctionExpression': case 'ArrowFunctionExpression': { const f = closure(n); return f ? [f, true] : native(n) }
      case 'ChainExpression': return X(n.expression)
      case 'MemberExpression': return [member(n), true]
      case 'CallExpression': return call(n)
      case 'NewExpression': {
        const c = n.callee
        if (c.type === 'Identifier' && !/^(Array|Object|String|Number|Function)$/.test(c.name) && !JAVA_NAMES.has(c.name) && (c.binding || !members.has(c.name))) return [`new ${c.binding?.out ?? c.name}(${args(n.arguments, c.name === 'Promise' ? { now: true, caught: hasCatch(n), drops: true } : {})})`, true]
        if (c.type !== 'Identifier' && !waits(c)) return [`Reflect.construct(${E(c)}, [${args(n.arguments)}])`, true]
        return native(n)
      }
      case 'AwaitExpression': return [`${P(n.argument)}.await()`, true]
      case 'ConditionalExpression': {
        const nodes = /^(null|undef)$/.test(kind(n.alternate)) && testedFirst(n.test, n.consequent)
        if (nodes && short(n, 'safe', 'an object or null')) return [safely(nodes, n.consequent), true]
        const t = truth(n.test), test = t[1] || !/Logical/.test(n.test.type) ? t[0] : `(${t[0]})`
        return [`${test} ? ${branch(known(n.test, true), () => P(n.consequent))} : ${branch(known(n.test, false), () => P(n.alternate))}`, false]
      }
      case 'LogicalExpression': return logical(n)
      case 'BinaryExpression': return binary(n)
      case 'AssignmentExpression': return assign(n)
      case 'UpdateExpression': {
        if (n.argument.type === 'MemberExpression' && isStyle(n.argument.object)) return native(n)
        const t = n.argument.type === 'Identifier' ? E(n.argument) : member(n.argument, true)
        return [n.prefix ? n.operator + t : t + n.operator, false]
      }
      case 'UnaryExpression': switch (n.operator) {
        case '!': return n.argument.type === 'UnaryExpression' && n.argument.operator === '!' ? [`Boolean(${E(n.argument.argument)})`, true] : truth(n)
        case '-': return ['-' + number(n.argument), n.argument.type === 'Literal']
        case '+': return [`Number(${E(n.argument)})`, true]
        case 'delete': {
          const a = n.argument
          if (a.type !== 'MemberExpression') return native(n)
          return [`Reflect.deleteProperty(${E(a.object)}, ${a.computed ? E(a.property) : quote(a.property.name)})`, true]
        }
        default: return native(n)
      }
      default: return native(n)
    }
  }

  // ---- closures ----

  const pad = d => ' '.repeat(indent + d * 4)

  /** Is the function called, by name, where what it throws is caught? */
  function throwsAreCaught(f, seen = new Set()) {
    if (seen.has(f)) return false
    seen.add(f)
    const b = names.all.find(x => x.decls.includes(f) || x.writes.includes(f))
    return !!b?.refs.some(r => {
      if (r.parent.type !== 'CallExpression' || r.parent.callee !== r) return false
      for (let x = r, p = r.parent; x !== fn; x = p, p = p.parent) {
        if (p.type === 'TryStatement' && x === p.block && p.handler) return true
        if (p.type === 'MemberExpression' && x === p.object && p.property.name === 'catch') return true
        if (isFunction(p)) return p !== fn && throwsAreCaught(p, seen)
      }
      return false
    })
  }

  /** Is what the function returns never looked at? */
  function isUnread(f) {
    const p = f.parent
    if (p.type === 'AssignmentExpression' && p.left.type === 'MemberExpression' && !p.left.computed && p.left.object.name !== 'window' && DROPS_RESULT.has('.' + p.left.property.name)) return true
    const b = names.all.find(x => x.decls.includes(f) || x.writes.includes(f))
    return !!b && b.refs.every(x => (x.parent.type === 'CallExpression' && (x.parent.callee === x ? x.parent.parent.type === 'ExpressionStatement' : DROPS_RESULT.has(x.parent.callee.name ?? x.parent.callee.property?.name))) || b.writes.some(w => w === x.parent.init || w === x.parent.right))
  }

  /** Is `n` what the f of `list.filter(f)` returns? Only its truth matters. */
  function isVerdict(n) {
    let f = n.parent
    while (f && !isFunction(f)) f = f.parent
    return n.type === 'LogicalExpression' && n.operator !== '??' && f?.parent?.type === 'CallExpression' && f.parent.arguments[0] === f && /^(filter|some|every|find|findIndex)$/.test(f.parent.callee.property?.name)
  }

  /** The closure for a function, or null when it has to stay JavaScript. */
  function closure(f, { drops = false, now = false, caught = false } = {}) {
    if (f.generator || (f.async && !waits(f.body))) return null
    if (names.all.some(b => b.kind === 'self' && b.scope.node === f && b.refs.length)) return null
    const plain = p => p.type === 'Identifier' || /^(Object|Array)Pattern$/.test(p.type) || (p.type === 'AssignmentPattern' && p.left.type === 'Identifier')
    if (!f.params.every(plain)) return null
    const saved = [trying, facts]
    trying = caught || throwsAreCaught(f) ? 'read' : now && trying
    facts = new Set([...facts].filter(p => !p.includes('.') && !names.all.some(b => b.out === p && b.writes.length > 1)))
    const first = []
    depth++
    const params = f.params.map(p => {
      if (p.type === 'Identifier') return p.binding.out
      if (p.type === 'AssignmentPattern') return `${p.left.binding.out} = ${E(p.right)}`
      const whole = fresh('arg')
      destructure(p, whole, first)
      return whole
    }).join(', ')
    const head = `{ ${params ? params + ' ' : ''}->`
    let lines
    if (f.body.type !== 'BlockStatement') {
      const v = isVerdict(f.body) ? T(f.body) : E(f.body)
      lines = [...first, (drops && !/^[[{]/.test(v) ? '' : 'return ') + v]
    } else {
      lines = [...first, ...block(f.body, f)]
      // The value of the last statement is what a closure returns
      if (!drops && !isUnread(f) && ends(f.body) && /^(Expression|If|Try|Switch|Labeled)/.test(f.body.body.at(-1)?.type ?? '') && !short(f, 'return', 'nothing uses what this function returns')) lines.push('return')
    }
    if (aliases.has(f)) lines.unshift(`def ${aliases.get(f).name} = ${aliases.get(f).value}`)
    depth--
    ;[trying, facts] = saved
    if (!lines.length) return head + ' }'
    const only = lines.length === 1 && lines[0].replace(/^return (?![[{])/, '')
    if (only && only !== 'return' && !/\n|\/\//.test(only) && only.length < 100) return `${head} ${only} }`
    return `${head}\n${lines.map(l => l && pad(depth + 1) + l).join('\n')}\n${pad(depth)}}`
  }

  /** Lines that read the parts of `source` a pattern names. */
  function destructure(pattern, source, out, declare = b => b.hoist ? '' : 'def ') {
    const read = (target, value) => {
      let t = target, v = value
      if (t.type === 'AssignmentPattern') { v = `nativeJs(${quoteCode(`${value} === undefined`)}) ? ${P(t.right)} : ${value}`; t = t.left }
      if (t.type === 'Identifier') return void out.push(`${declare(t.binding)}${t.binding.out} = ${v}`)
      const part = fresh('part')
      out.push(`def ${part} = ${v}`)
      destructure(t, part, out, declare)
    }
    if (pattern.type === 'ArrayPattern') pattern.elements.forEach((e, i) => { if (e?.type === 'RestElement') throw new Unsupported('a rest element'); if (e) read(e, `${source}[${i}]`) })
    else pattern.properties.forEach(p => { if (p.type !== 'Property' || p.computed) throw new Unsupported('a rest element'); read(p.value, `${source}.${memberName(p.key.name ?? String(p.key.value))}`) })
  }

  // ---- statements: lines without the indentation of the block they are in ----

  /** Can control reach the end of `n`? */
  function ends(n) {
    switch (n?.type) {
      case 'ReturnStatement': case 'ThrowStatement': return false
      case 'BlockStatement': return n.body.every(ends)
      case 'IfStatement': return !n.alternate || ends(n.consequent) || ends(n.alternate)
      case 'TryStatement': return (!n.finalizer || ends(n.finalizer)) && (ends(n.block) || (n.handler && ends(n.handler.body)))
      default: return true
    }
  }

  /** The comments before `until`, and an empty line where there was one. */
  function flush(until, out) {
    const gap = at => { if (out.length && out.at(-1) !== '' && /\n[ \t]*\n[ \t]*$/.test(src.slice(fn.body.start, at))) out.push('') }
    while (comment < comments.length && comments[comment].start < until) {
      const c = comments[comment++]
      if (c.start < fn.body.start) continue
      gap(c.start)
      out.push('//' + c.value.trimEnd())
    }
    gap(until)
  }

  /** The statements of a block, after the variables it has to declare first. */
  function block(n, scopeNode = n) {
    const list = n.type === 'BlockStatement' ? n.body : [n], out = []
    const hoisted = names.all.filter(b => b.scope.node === scopeNode && b.hoist)
    const vars = hoisted.filter(b => b.kind !== 'function'), fns = hoisted.filter(b => b.kind === 'function')
    if (vars.length + fns.length) out.push('def ' + [...vars, ...fns].map(b => b.out).join(', '))
    const at = comment
    fns.forEach(b => { comment = comments.findIndex(c => c.start > b.decls.at(-1).start); if (comment < 0) comment = comments.length; out.push(`${b.out} = ${closureOf(b.decls.at(-1))}`) })
    comment = at
    for (const s of list) {
      if (s.type === 'FunctionDeclaration' && s.id && names.all.some(b => b.hoist && b.decls.includes(s))) { while (comments[comment]?.start < s.end) comment++; continue }
      flush(s.start, out)
      const lines = S(s)
      const c = comments[comment]
      if (lines.length && c && c.start >= s.end && !src.slice(s.end, c.start).includes('\n')) { lines[lines.length - 1] += ' //' + c.value.replace(/\s+$/, ''); comment++ }
      out.push(...lines)
    }
    flush(n.end, out)
    if (out.at(-1) === '') out.pop()
    return out
  }

  function closureOf(f) {
    const c = closure(f)
    if (!c) throw new Unsupported(f.generator ? 'a generator' : 'a function declaration with no Groovy form')
    return c
  }

  function braces(n) {
    depth++
    const lines = block(n).map(l => l && pad(depth) + l)
    depth--
    return `{\n${lines.join('\n')}${lines.length ? '\n' : ''}${pad(depth)}}`
  }

  /** `value` stored by `store`, with a left operand that may only be evaluated once taken apart into statements. */
  function store(target, n, first) {
    if (takenApart(n)) {
      const lines = store(target, n.left, first)
      const test = TRUTH_IS_THE_SAME.has(kind(n.left)) ? target : `Boolean(${target})`
      return [...lines, `if (${n.operator === '||' ? '!' : ''}${test}) ${target} = ${branch(known(n.left, n.operator === '&&'), () => E(n.right))}`]
    }
    return [`${first}${target} = ${E(n)}`]
  }

  function declaration(n) {
    return n.declarations.flatMap(d => {
      if (d.id.type !== 'Identifier') {
        const out = []
        let from = d.init && simple(d.init) ? E(d.init) : null
        if (!from) out.push(`def ${from = fresh('parts')} = ${E(d.init)}`)
        destructure(d.id, from, out)
        return out
      }
      const b = d.id.binding, self = d.init && contains(d.init, x => x.binding === b)
      if (!d.init) return b.hoist ? [] : [`def ${b.out}`]
      if (self && !b.hoist) return [`def ${b.out}`, ...store(b.out, d.init, '')]
      const lines = store(b.out, d.init, b.hoist ? '' : 'def ')
      if (path(d.init) && facts.has(path(d.init))) learn([b.out])
      return lines
    })
  }

  function forLoop(n) {
    let init = '', before = []
    if (n.init?.type === 'VariableDeclaration') {
      const ds = n.init.declarations
      if (ds.some(d => d.id.type !== 'Identifier' || d.id.binding.hoist || !d.init)) before = declaration(n.init)
      else {
        const d = ds[0], counts = ds.length === 1 && Number.isInteger(d.init.value) && d.id.binding.writes.every(w => w === d.init || w?.type === 'UpdateExpression' || (w?.type === 'AssignmentExpression' && /^[-+]=$/.test(w.operator) && Number.isInteger(w.right.value)))
        init = (counts ? 'int ' : 'def ') + ds.map(x => `${x.id.binding.out} = ${E(x.init)}`).join(', ')
      }
    } else if (n.init) before = n.init.type === 'SequenceExpression' ? n.init.expressions.map(E) : [E(n.init)]
    return branch([], () => {
      const test = n.test ? T(n.test) : '', update = !n.update ? '' : n.update.type === 'SequenceExpression' ? n.update.expressions.map(E).join(', ') : E(n.update)
      return [...before, `for (${init}; ${test}; ${update}) ${branch(n.test ? known(n.test, true) : [], () => braces(n.body))}`]
    })
  }

  /** What for...in goes over: inherited names too, and nothing for null. */
  function keysOf(n) {
    if (kind(n) === 'object') return `Object.keys(${E(n)})`
    const at = choose(n, 'keys', 'not null, and it inherits nothing', 3)
    if (at < 2) return `Object.keys(${at ? `${P(n)} ?: [:]` : E(n)})`
    if (waits(n)) throw new Unsupported('await inside for...in')
    const code = `((o, names = []) => { for (const name in o) names.push(name); return names })(${rawSource(n)})`
    raw.push(code)
    return `nativeJs(${quoteCode(code)})`
  }

  function forEach(n) {
    const target = n.left.type === 'VariableDeclaration' ? n.left.declarations[0].id : n.left
    if (n.await) throw new Unsupported('for await')
    const right = n.type === 'ForInStatement' ? keysOf(n.right) : kind(n.right) === 'array' || short(n, 'each', 'a list') ? E(n.right) : `Array.from(${E(n.right)})`
    const b = target.binding, plain = target.type === 'Identifier' && b && n.left.type === 'VariableDeclaration' && !b.hoist
    const each = plain ? b.out : fresh('item'), first = []
    if (!plain) { if (target.type === 'Identifier') first.push(`${b ? b.out : target.name} = ${each}`); else if (/Pattern$/.test(target.type)) destructure(target, each, first); else throw new Unsupported('a loop over a property') }
    return branch([], () => {
      depth++
      const lines = [...first, ...block(n.body)].map(l => l && pad(depth) + l)
      depth--
      return [`for (${each} in ${right}) {\n${lines.join('\n')}\n${pad(depth)}}`]
    })
  }

  function switchOf(n) {
    const last = n.cases.findIndex(c => !c.test)
    if (last >= 0 && last < n.cases.length - 1) throw new Unsupported('a switch whose default is not last')
    if (n.cases.some(c => c.test && c.test.type !== 'Literal')) throw new Unsupported('a switch over expressions')
    const subject = E(n.discriminant)
    depth++
    const hoisted = names.all.filter(b => b.scope.node === n && b.hoist)
    const cases = n.cases.map(c => branch([], () => {
      depth++
      const lines = c.consequent.flatMap(s => { const out = []; flush(s.start, out); return [...out, ...S(s)] }).map(l => l && pad(depth) + l)
      depth--
      return [pad(depth) + (c.test ? `case ${E(c.test)}:` : 'default:'), ...lines].join('\n')
    }))
    depth--
    return [...hoisted.map(b => `def ${b.out}`), `switch (${subject}) {\n${cases.join('\n')}\n${pad(depth)}}`]
  }

  function S(n) {
    switch (n.type) {
      case 'EmptyStatement': return []
      case 'VariableDeclaration': return declaration(n)
      case 'FunctionDeclaration': {
        const b = names.all.find(x => x.decls.includes(n))
        return b.refs.some(r => inside(r, n)) ? [`def ${b.out}`, `${b.out} = ${closureOf(n)}`] : [`def ${b.out} = ${closureOf(n)}`]
      }
      case 'ExpressionStatement': return expression(n.expression)
      case 'BlockStatement': return block(n)
      case 'ReturnStatement': {
        if (!n.argument || n.argument.name === 'undefined') return ['return']
        const a = n.argument
        if (isVerdict(a)) return [`return ${T(a)}`]
        if (takenApart(a)) {
          const v = fresh('value'), lines = store(v, a, 'def ')
          return [...lines, `return ${v}`]
        }
        return [`return ${E(a)}`]
      }
      case 'IfStatement': {
        const test = T(n.test), then = branch(known(n.test, true), () => braces(n.consequent))
        // `if (x) return` on one line stays on one
        const only = !n.alternate && !src.slice(n.start, n.end).includes('\n') && /^\{\n *([^\n]*)\n *\}$/.exec(then)?.[1]
        let text = `if (${test}) ${only && only.length + test.length < 90 && !/\/\/|^(def|if|for|while) /.test(only) ? only : then}`
        if (n.alternate) text += ' else ' + branch(known(n.test, false), () => n.alternate.type === 'IfStatement' ? S(n.alternate)[0] : braces(n.alternate))
        if (!ends(n.consequent)) learn(known(n.test, false))
        return [text]
      }
      case 'ForStatement': return forLoop(n)
      case 'ForInStatement': case 'ForOfStatement': return forEach(n)
      case 'WhileStatement': return branch([], () => [`while (${T(n.test)}) ${branch(known(n.test, true), () => braces(n.body))}`])
      case 'DoWhileStatement': return branch([], () => [`do ${braces(n.body)} while (${T(n.test)})`])
      case 'SwitchStatement': return switchOf(n)
      case 'BreakStatement': return ['break' + (n.label ? ' ' + n.label.name : '')]
      case 'ContinueStatement': return ['continue' + (n.label ? ' ' + n.label.name : '')]
      case 'LabeledStatement': return [`${n.label.name}:`, ...S(n.body)]
      case 'ThrowStatement': return [`throw ${E(n.argument)}`]
      case 'TryStatement': {
        const before = trying, facts0 = facts
        if (n.handler) trying = n.handler.param && targets(n.handler.param).some(id => id.binding.refs.some(x => x !== id)) ? 'read' : 'dropped'
        facts = new Set(facts0)
        let text = `try ${braces(n.block)}`
        trying = before
        facts = facts0
        if (n.handler) {
          if (n.handler.param && n.handler.param.type !== 'Identifier') throw new Unsupported('a pattern in catch')
          text += ` catch (${n.handler.param ? n.handler.param.binding.out : 'ignored'}) ${branch([], () => braces(n.handler.body))}`
        }
        if (n.finalizer) text += ` finally ${braces(n.finalizer)}`
        return [text]
      }
      default: throw new Unsupported(n.type.replace(/(Statement|Declaration)$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())
    }
  }

  function expression(n) {
    if (n.type === 'SequenceExpression') return n.expressions.flatMap(expression)
    if (n.type === 'ChainExpression') return expression(n.expression)
    if (n.type === 'UnaryExpression' && /^(void|!)$/.test(n.operator)) return expression(n.argument)
    const body = (paths, x) => { depth++; const lines = branch(paths, () => expression(x)).map(l => l && pad(depth) + l); depth--; return `{\n${lines.join('\n')}\n${pad(depth)}}` }
    if (n.type === 'LogicalExpression' && n.operator !== '??') {
      const and = n.operator === '&&', nodes = and && testedFirst(n.left, n.right)
      if (nodes && short(n, 'safe', 'an object or null')) return [safely(nodes, n.right)]
      return [`if (${T(n.left, !and)}) ${body(known(n.left, and), n.right)}`]
    }
    if (n.type === 'ConditionalExpression') return [`if (${T(n.test)}) ${body(known(n.test, true), n.consequent)} else ${body(known(n.test, false), n.alternate)}`]
    if (n.type === 'AssignmentExpression') {
      if (/^(\|\||&&)=$/.test(n.operator) && simple(n.left)) return [`if (${T(n.left, n.operator === '||=')}) ${E({ ...n, operator: '=' })}`]
      if (n.operator === '=' && n.left.type === 'Identifier' && n.left.binding && !contains(n.right, x => x.binding === n.left.binding)) { const lines = store(n.left.binding.out, n.right, ''); forget(n.left); return lines }
      if (n.operator === '=' && takenApart(n.right) && n.left.type === 'MemberExpression' && simple(n.left)) {
        const v = fresh('value'), lines = store(v, n.right, 'def ')
        return [...lines, `${member(n.left, true)} = ${v}`]
      }
    }
    return [E(n)]
  }

  // ---- the method ----

  let returns = false
  walk(fn.body, n => { if (n !== fn.body && isFunction(n)) return false; if (n.type === 'ReturnStatement' && n.argument) returns = true })
  if (fn.body.body.some(s => s.type === 'ClassDeclaration')) throw new Unsupported('a class')
  const isVoid = !returns && !method.typed
  const lines = block(fn.body, fn)
  if (!isVoid && ends(fn.body) && /^(Expression|If|Try|Switch|Labeled)/.test(fn.body.body.at(-1)?.type ?? '')) lines.push('return')
  if (aliases.has(fn)) lines.unshift(`def ${aliases.get(fn).name} = ${aliases.get(fn).value}`)
  return { groovy: lines.map(l => l && pad(0) + l).join('\n'), isVoid, raw, spots, assumes: [...assumed.values()] }
}
