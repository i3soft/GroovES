// Which declaration each name in a JavaScript function refers to, and what the variable will be called in Groovy.

const isFunction = n => /Function/.test(n.type)
const skipped = new Set(['parent', 'binding', 'scope'])

export function children(node) {
  const out = []
  for (const key in node) {
    if (skipped.has(key)) continue
    const v = node[key]
    if (Array.isArray(v)) out.push(...v.filter(x => x?.type))
    else if (v?.type) out.push(v)
  }
  return out
}

export function walk(node, visit) {
  if (visit(node) === false) return
  children(node).forEach(c => walk(c, visit))
}

/** The names a declaration or parameter binds. */
export function targets(p) {
  if (!p) return []
  switch (p.type) {
    case 'Identifier': return [p]
    case 'AssignmentPattern': return targets(p.left)
    case 'RestElement': return targets(p.argument)
    case 'ArrayPattern': return p.elements.flatMap(targets)
    case 'ObjectPattern': return p.properties.flatMap(x => targets(x.type === 'Property' ? x.value : x))
    default: return []
  }
}

// Words Groovy reads as something else, and names the emitted JavaScript uses itself.
export const GROOVY_WORDS = new Set(`abstract as assert boolean break byte case catch char class const continue def default do double else enum extends false
  final finally float for goto if implements import in instanceof int interface it long native new null package private protected public record return
  sealed short static strictfp super switch synchronized this threadsafe throw throws trait transient true try var void volatile while yield permits
  owner delegate thisObject async await defer val`.trim().split(/\s+/))

class Scope {
  constructor(node, parent, fn) { Object.assign(this, { node, parent, fn: fn ?? parent.fn, vars: new Map() }); node.scope = this }
  find(name) { for (let s = this; s; s = s.parent) if (s.vars.has(name)) return s.vars.get(name) }
  declare(id, kind, node) {
    let b = this.vars.get(id.name)
    if (!b) this.vars.set(id.name, b = { name: id.name, kind, scope: this, decls: [], refs: [], writes: [] })
    b.decls.push(node)
    return b
  }
}

/** Links names to their declarations below `fn`, the method, and returns every binding. */
export function analyse(fn) {
  walk(fn, n => { children(n).forEach(c => { c.parent = n }) })
  const all = [], globals = new Set()

  function hoistVars(node, scope) {
    walk(node, n => {
      if (n !== node && isFunction(n)) return false
      if (n.type === 'VariableDeclaration' && n.kind === 'var') n.declarations.forEach(d => targets(d.id).forEach(id => scope.declare(id, 'var', d)))
    })
  }
  function declareBlock(statements, scope) {
    for (const s of statements) {
      if (s.type === 'VariableDeclaration' && s.kind !== 'var') s.declarations.forEach(d => targets(d.id).forEach(id => scope.declare(id, s.kind, d)))
      else if (s.type === 'FunctionDeclaration') scope.declare(s.id, 'function', s)
      else if (s.type === 'ClassDeclaration') scope.declare(s.id, 'class', s)
    }
  }

  function visit(n, scope) {
    if (isFunction(n)) {
      const own = new Scope(n, scope, n)
      if (n.type === 'FunctionExpression' && n.id) own.declare(n.id, 'self', n)
      n.params.forEach(p => targets(p).forEach(id => own.declare(id, 'param', n)))
      hoistVars(n.body, own)
      if (n.body.type === 'BlockStatement') declareBlock(n.body.body, own)
      n.params.forEach(p => visit(p, own))
      if (n.body.type === 'BlockStatement') n.body.body.forEach(s => visit(s, own))
      else visit(n.body, own)
      return
    }
    if (n.type === 'BlockStatement' || n.type === 'SwitchStatement') {
      scope = new Scope(n, scope)
      declareBlock(n.type === 'BlockStatement' ? n.body : n.cases.flatMap(c => c.consequent), scope)
    } else if (/^For/.test(n.type)) {
      scope = new Scope(n, scope)
      declareBlock([n.init ?? n.left].filter(Boolean), scope)
    } else if (n.type === 'CatchClause') {
      scope = new Scope(n, scope)
      targets(n.param).forEach(id => scope.declare(id, 'catch', n))
    }
    if (n.type === 'Identifier') {
      const p = n.parent
      if (p.type === 'MemberExpression' && p.property === n && !p.computed) return
      if ((p.type === 'Property' || p.type === 'MethodDefinition' || p.type === 'PropertyDefinition') && p.key === n && !p.computed) return
      if (/^(Labeled|Break|Continue)/.test(p.type)) return
      const b = scope.find(n.name)
      if (!b) { globals.add(n.name); return }
      n.binding = b
      b.refs.push(n)
      n.scope = scope
      return
    }
    children(n).forEach(c => visit(c, scope))
  }
  visit(fn, null)

  walk(fn, n => {
    if (!n.scope?.vars || n.scope.node !== n) return
    for (const b of n.scope.vars.values()) all.push(b)
  })
  for (const b of all) for (const ref of b.refs) {
    const p = ref.parent
    if (p.type === 'VariableDeclarator' && p.id === ref) { ref.declares = true; if (p.init) b.writes.push(p.init); else if (/^For(In|Of)/.test(p.parent.parent.type) && p.parent.parent.left === p.parent) b.writes.push(p.parent.parent) }
    else if (p.type === 'AssignmentExpression' && p.left === ref) b.writes.push(p)
    else if (p.type === 'UpdateExpression') b.writes.push(p)
    else if (/^For(In|Of)/.test(p.type) && p.left === ref) b.writes.push(p)
    else if (/Pattern|RestElement/.test(p.type) || (p.type === 'Property' && p.parent.type === 'ObjectPattern')) { ref.declares = true; b.writes.push(null) }
  }
  return { all, globals }
}

/** Gives every binding a Groovy name: no word of the language, and none that hides another variable. */
export function rename(fn, { all, globals }, fixed) {
  const taken = new Set([...all.map(b => b.name), ...globals])
  const fresh = name => { let i = 2; while (taken.has(name + i)) i++; taken.add(name + i); return name + i }
  for (const b of all) {   // outer scopes come first
    if (fixed.has(b)) { b.out = b.name; continue }
    b.out = GROOVY_WORDS.has(b.name) || /^_(self|this\$|c\d+|\$.*)?$/.test(b.name) ? fresh(b.name.replace(/^_/, 'v')) : b.name
    for (let s = b.scope.parent; s; s = s.parent) if ([...s.vars.values()].some(o => o.out === b.out)) { b.out = fresh(b.out); break }
  }
  return fresh
}

/** Is `node` inside a loop that is itself inside `outer`? */
export function inLoop(node, outer) {
  for (let n = node; n && n !== outer; n = n.parent) if (/^(For|While|DoWhile)/.test(n.parent?.type ?? '') && n.parent.init !== n && n.parent !== outer) return true
  return false
}

export { isFunction }
