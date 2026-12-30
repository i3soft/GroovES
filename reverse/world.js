// The mock browser. `world` runs inside the context of the code it serves, so that its lists and objects are of the same
// kind as that code makes. What a value is depends on the seed and on where it comes from ("document.body.style"), never
// on when it is read, so two versions of a method that do the same see the same. Calls, writes, `new` and results are logged.

export function world({ keys, facts, names, returns, holds, inLocation, runsNow, stringOnly, present, tick, limit }) {
  const HOSTLIST = /^(querySelectorAll\(\)|getElementsBy\w+\(\)|\.(files|children|childNodes|options|rows|cells|touches|changedTouches))$/
  const TEXTS = ['abc', 'Hello, big world', 'a b\nc', '12', ' x ', 'http://site.test/a/b.pdf?x=1#h', 'aGVsbG8=', 'é"<b>\'', 'A']
  const NUMBERS = [0, 1, 2, 3, 10, 37, -4, 0.1, 7.55, 1280, 65537]
  let seed = 0, log = [], queue = [], calls = {}, cache = new Map(), paths = new WeakMap(), fns = new WeakMap(), nFns = 0, seen = {}, dead = false, happy = true, lost = null, rounds = 0, most = 0

  class Host { }
  class HostList { }
  const known = new Set(names)

  // ---- chance, from the seed and a path ----
  function hash(s) { let h = 2166136261 ^ seed; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); return (h ^ h >>> 15) >>> 0 }
  const chance = (path, p) => hash(path) / 4294967296 < p
  const pick = (path, list) => list[hash(path + '?') % list.length]

  function note(what, value) {
    if (dead) throw new Stop()
    log.push(what + (value === undefined ? '' : ' ' + value))
    if (log.length > limit) { dead = true; throw new Stop() }
  }
  class Stop extends Error { constructor() { super('too much') } }

  // ---- values ----
  const nothing = { props: [], lits: [], texts: [] }, stranger = { ...nothing, props: ['-'] }   // some other object, with none of the members the method names
  const fact = key => key === 'other' || key === 'target' ? stranger : facts[keys[key] ?? key] ?? nothing

  function make(key, path, depth) {
    if (cache.has(path)) return cache.get(path)
    const v = create(key, path, depth)
    cache.set(path, v)
    return v
  }

  function typed(kind, key, path, depth) {
    const u = fact(key), lits = u.lits.filter(l => typeof l === (kind === 'boolean' ? 'boolean' : kind === 'int' ? 'number' : 'string'))
    if (kind === 'string') return pick(path, [...lits, ...lits, ...u.texts, ...(u.json ? [JSON.stringify(plain(u.json, path, 1))] : []), ...TEXTS, happy ? 'abc' : ''])
    if (kind === '~string') return !happy && chance(path + 'n', 0.1) ? undefined : typed('string', key, path, depth)
    if (kind === 'string?') return !happy && chance(path + 'n', 0.3) ? null : typed('string', key, path, depth)
    if (kind === 'boolean') return chance(path, 0.5)
    if (kind === 'int' || kind === 'number') return pick(path, [...lits, 0, 1, 2, 5, kind === 'int' ? -1 : 7.5, 40])
    if (kind === 'date') return !happy && chance(path + 'n', 0.1) ? NaN : 1767225600000 + hash(path) % 1e9
    if (kind === 'array') return list(key, path, depth, HOSTLIST.test(key))
    return host(key, path, depth)
  }

  function create(key, path, depth) {
    const u = fact(key), bag = [], add = (w, f) => bag.push([w, f]), lists = !(u.props.length && /^cb:/.test(key))
    if (u.held) return (happy || chance(path + 'ok', 0.75)) ? Promise.resolve(make(u.held, path + '>', depth + 1)) : Promise.reject(make('error', path + '>error', depth + 1))
    if (key === 'error') return chance(path, 0.7) ? new Error('no ' + path) : host(key, path, depth)
    if (HOSTLIST.test(key)) return list(key, path, depth, true)
    if ((u.called && !u.tested) || depth > 7) return u.called ? hostFn(key, path, path, depth) : null
    if (u.called) add(24, () => hostFn(key, path, path, depth))
    if (u.props.length) { add(12, () => host(key, path, depth)); add(8, () => plain(key, path, depth)) }
    if (u.json) { add(16, () => JSON.stringify(plain(u.json, path, depth))); if (!happy) add(2, () => '{bad') }
    if (u.str) add(9, () => pick(path, TEXTS))
    for (const l of u.lits) add(6, () => l)
    for (const t of u.texts) add(6, () => t)
    if (u.num) add(9, () => pick(path, NUMBERS))
    if (u.arr && lists) add(18, () => list(key, path, depth))
    if (u.list && lists) { add(8, () => list(key, path, depth)); if (!u.arr) add(5, () => pick(path, TEXTS)) }
    if (u.date) add(12, () => new Date(1767225600000 + hash(path) % 1e10))
    if (u.map) add(9, () => new Map([['k', make(key + '[]', path + '[k]', depth + 1)]]))
    if (u.set) add(9, () => new Set([1, 'a']))
    if (u.plain && !u.list && !u.arr) add(10, () => plain(key, path, depth))
    if (u.text && !bag.length) { add(8, () => pick(path, TEXTS)); add(5, () => pick(path, NUMBERS)) }
    if (!bag.length) {
      if (!u.index) add(5, () => host(key, path, depth))
      add(5, () => pick(path, TEXTS)); add(4, () => pick(path, NUMBERS)); add(u.index ? 0 : 3, () => true)
      if (!happy && !u.index && !u.text && !u.tested) { add(2, () => list(key, path, depth)); add(2, () => plain(key, path, depth)); add(1, () => new Date(1767225600000)) }
    }
    if (!happy) {
      const w = bag.reduce((s, b) => s + b[0], 0)
      // Nothing, and what counts as false or empty among the kinds of value the method uses it as.
      // Not a list where only its properties are read: Groovy reads x.name of a list from every element. And no empty list
      // or map for what is only asked about: the short `if (x)` takes that for granted, and the report says so.
      const known = bag.length && (u.called || u.props.length || u.json || u.str || u.num || u.arr || u.list || u.date || u.plain || u.map || u.set || u.lits.length)
      const empty = u.tested ? 0.1 : 0.03
      ;[[0.1, null, true], [0.1, undefined, true], [0.05, '', u.str || (u.list && !u.arr)], [0.05, 0, u.num], [0.05, false, u.lits.includes(true)], [0.02, NaN, u.num]].forEach(([p, v, fits]) => { if (fits || !known) add(w * p, () => v) })
      if (!u.list && !u.arr && (u.plain || u.props.length || (!known && !u.tested))) add(w * empty, () => ({}))
      if (lists && (u.arr || u.list || (!known && !u.text && !u.tested))) add(w * empty, () => [])
    }
    let at = hash(path + '!') / 4294967296 * bag.reduce((s, b) => s + b[0], 0)
    for (const [w, f] of bag) if ((at -= w) < 0) return f()
    return bag[0][1]()
  }

  function list(key, path, depth, hosts) {
    const u = fact(key), k = u.elem ?? key + '[]', n = happy ? 2 : hash(path + '#') % 4
    const items = Array.from({ length: n }, (_, i) => hosts === true ? host(k, `${path}[${i}]`, depth + 1) : make(k, `${path}[${i}]`, depth + 1))
    if (hosts !== true) return items
    const l = Object.assign(new HostList(), items)
    Object.defineProperties(l, { length: { value: n }, item: { value: i => items[i] ?? null }, forEach: { value: (f, t) => items.forEach((x, i) => f.call(t, x, i, l)) }, [Symbol.iterator]: { value: () => items[Symbol.iterator]() } })
    paths.set(l, path)
    return l
  }

  function plain(key, path, depth) {
    const u = fact(key), o = {}
    if (depth > 6) return o
    for (const p of u.props) if (happy || Object.hasOwn(holds, p) || (fact('.' + p).called && !fact('.' + p).tested) || !chance(path + '.' + p + '-', 0.15)) o[p] = property(p, `${path}{}.${p}`, depth + 1)
    if (u.plain && !u.props.length) { o.one = make(u.elem ?? key + '[]', path + '{}.one', depth + 1); if (!happy) o['two-x'] = 2 }
    return o
  }

  // What every element, and the document, has.
  const isThere = (p, path) => /^(style|classList|dataset)$/.test(p) || /(^|\.)document\.(body|head|documentElement)$/.test(path)

  function property(p, path, depth) {
    if (!cache.has(path) && !fact('.' + p).called) {
      const kind = inLocation.has(p) && /(^|\.)location\.\w+$/.test(path) ? 'string' : Object.hasOwn(holds, p) ? holds[p] : null
      if (kind) cache.set(path, typed(kind, '.' + p, path, depth))
      else if (isThere(p, path)) cache.set(path, host('.' + p, path, depth))
    }
    const v = make('.' + p, path, depth)
    return v === null && /^(window|globalThis|navigator)\.\w+$/.test(path) ? undefined : v   // a feature the browser lacks
  }

  function host(key, path, depth, made) {
    const u = fact(key), proxy = new Proxy(Object.create(Host.prototype), handler(path, depth, u, made))
    paths.set(proxy, path)
    return proxy
  }

  // What every such object has whether or not the method names it: the output may ask for them.
  const always = { '.style': ['setProperty'] }

  function handler(path, depth, u, made) {
    const own = new Map()
    const read = p => {
      if (own.has(p)) return own.get(p)
      if (typeof p === 'symbol') return p === Symbol.toPrimitive ? () => `<${path}>` : undefined
      if (p === 'toString') return () => `<${path}>`
      if (p === 'constructor') return Host
      if (/^(then|catch|finally|toJSON|length)$/.test(p) && !(p === 'length' && known.has(p))) return undefined
      if (/^\d+$/.test(p)) return u.elem || u.arr ? make(u.elem ?? '[]', `${path}[${p}]`, depth + 1) : undefined
      if (stringOnly.has(p) && !u.props.includes(p) && !/(^|\.)location$/.test(path)) return undefined
      if (p === 'length') return happy ? 2 : hash(path + '#') % 4
      if ((always['.' + path.split('.').pop()] ?? []).includes(p)) return hostFn('.' + p, `${path}.${p}`, path, depth)
      if (u.elem && known.has(p) && !u.props.includes(p)) return make(u.elem, `${path}.${p}`, depth + 1)   // x[name]
      return (u.props.length ? u.props.includes(p) : known.has(p) && p !== 'setProperty') ? property(p, `${path}.${p}`, depth + 1) : undefined
    }
    return {
      get: (t, p) => { if (dead) throw new Stop(); return read(p) },
      has: (t, p) => read(p) !== undefined,
      set: (t, p, v) => { note(`set ${path}.${String(p)} =`, show(v)); own.set(p, v); callbacks(v, 'cb:.' + String(p)); return true },
      deleteProperty: (t, p) => { note(`delete ${path}.${String(p)}`); own.set(p, undefined); return true },
      defineProperty: (t, p, d) => { note(`define ${path}.${String(p)} =`, show(d.value)); own.set(p, d.value); return true },
      ownKeys: () => [...own.keys()].filter(k => own.get(k) !== undefined),
      getOwnPropertyDescriptor: (t, p) => own.has(p) && own.get(p) !== undefined ? { value: own.get(p), enumerable: true, configurable: true, writable: true } : undefined
    }
  }

  /** Functions among what the page was given: it will call them later. */
  const isPlain = v => { const p = Object.getPrototypeOf(v); return p === Object.prototype || (!!p && Object.getPrototypeOf(p) === Object.prototype && Object.keys(p).length > 0) }   // or made by Object.create({ ... })
  function callbacks(v, name, deep = 0) {
    if (typeof v === 'function' && !paths.has(v)) queue.push([v, name])
    else if (v && typeof v === 'object' && deep < 2 && !paths.has(v) && (Array.isArray(v) || isPlain(v))) for (const k in v) callbacks(v[k], Array.isArray(v) ? name : 'cb:.' + k, deep + 1)
  }

  function hostFn(key, path, owner, depth) {
    const name = path.split('.').pop().replace(/\{\}$/, ''), props = handler(path, depth, fact(key))
    const f = new Proxy(function () { }, {
      ...props,
      get: (t, p) => p === Symbol.hasInstance ? v => { const q = v !== null && typeof v === 'object' && paths.get(v); return q ? made.get(v) === name || chance(name + q, 0.4) : false }
        : p === 'prototype' ? t.prototype : p === 'name' ? name : p === 'call' || p === 'apply' || p === 'bind' ? Function.prototype[p] : p === 'length' ? 0 : props.get(t, p),
      ownKeys: t => Reflect.ownKeys(t), getOwnPropertyDescriptor: (t, p) => Reflect.getOwnPropertyDescriptor(t, p), has: (t, p) => p in t || props.has(t, p),
      apply(t, self, args) {
        const n = calls[path] = (calls[path] ?? 0) + 1, result = `${path}()${n > 1 ? '#' + n : ''}`
        if (name === 'setProperty' && args.length === 2 && /^[a-z]+$/.test(args[0])) { self[args[0]] = args[1]; return undefined }   // the same as style.left = x
        if (runsNow.has(name) && typeof args[0] === 'function') { const l = list(key, result, depth + 1); note(`call ${path}`); return l[name] ? l[name](...args) : undefined }
        note(`call ${path}`, args.map(a => show(a)).join(', '))
        args.forEach((a, i) => callbacks(a, `cb:${name}:${i}`))
        if (/^remove|^replace(Child|With)|^clear/.test(name) && self && paths.has(self)) for (const p of ['firstChild', 'lastChild', 'firstElementChild', 'lastElementChild']) cache.set(`${paths.get(self)}.${p}`, null)
        if (/^(append|prepend|insert|replace|adopt)/.test(name)) for (const a of args) if (paths.has(a) && /\.(first|last)(Element)?Child$/.test(paths.get(a))) cache.set(paths.get(a), null)   // it has moved
        const kind = Object.hasOwn(returns, name) ? returns[name] : null
        if (kind && kind !== 'object') { if (!cache.has(result)) cache.set(result, typed(kind, HOSTLIST.test(name + '()') ? name + '()' : name + '()', result, depth + 1)); return cache.get(result) }
        if (kind) return cache.get(result) ?? (cache.set(result, fact(name + '()').held ? create(name + '()', result, depth + 1) : host(name + '()', result, depth + 1)), cache.get(result))
        return make(name + '()', result, depth + 1)
      },
      construct(t, args) {
        const n = calls['new ' + path] = (calls['new ' + path] ?? 0) + 1, where = `new ${path}${n > 1 ? '#' + n : ''}`
        note(where, args.map(a => show(a)).join(', '))
        args.forEach((a, i) => callbacks(a, `cb:${name}:${i}`))
        const o = host('new ' + name, where, depth + 1)
        made.set(o, name)
        return o
      }
    })
    paths.set(f, path)
    return f
  }
  const made = new WeakMap()

  // ---- writing values down ----
  const ENGINE = new RegExp([
    "Cannot (?:read|set) propert(?:y|ies) of (?:null|undefined)(?: \\((?:reading|setting) '[^']*'\\))?", "Cannot (?:convert|destructure|create|assign|delete)[^\\n<\"]*",
    "(?:\\(intermediate value\\)|[^\\s'\"<>])+ is not (?:a function(?: or its return value is not iterable)?|iterable|defined|a constructor|an object)", "(?:object null|undefined|null|object) is not [^\\n<\"]*",
    "No (?:such property|signature of method|method)[^\\n<\"]*", "Invalid (?:array length|time value|date|regular expression[^\\n]*)", "Unexpected (?:token|end|non-whitespace|number|string)[^\\n<]*", "Expected [^\\n]*JSON[^\\n<]*", "Right-hand side of[^\\n<\"]*",
    "(?:Reflect|Object|Array)\\.\\S+ called on[^\\n<\"]*", "Method \\S+ called on[^\\n<\"]*", "Maximum call stack size exceeded", "Bad control character[^\\n<]*"
  ].join('|'), 'g')
  // The words of an error on null are the engine's own, and differ between browsers: \uE002 marks those of Objects.requireNonNull.
  const text = s => s.replace(/(?:java\.lang\.NullPointerException: )?[\w.$()[\]'"]+ is null\b|java\.lang\.NullPointerException/gm, '\uE002<error>').replace(ENGINE, '<error>').replace(/(?:TypeError|ReferenceError): (?=<error>)/g, '')

  function show(v, depth = 0, stack = []) {
    if (v === null) return 'null'
    switch (typeof v) {
      case 'undefined': return '\uE001undefined'
      case 'string': return JSON.stringify(text(v))
      case 'number': return Object.is(v, -0) ? '0' : String(v)
      case 'boolean': case 'bigint': case 'symbol': return String(v)
    }
    if (paths.has(v)) return `<${paths.get(v)}>`
    if (typeof v === 'function') { if (!fns.has(v)) fns.set(v, ++nFns); return `function ${fns.get(v)}` }
    if (stack.includes(v)) return '<cycle>'
    if (depth > 6) return '...'
    const in_ = [...stack, v], go = x => show(x, depth + 1, in_)
    if (Array.isArray(v)) return `[${Array.from(v, go).join(', ')}]`
    if (v instanceof Date) return `Date ${+v}`
    if (v instanceof RegExp) return String(v)
    if (v instanceof Error) return /NullPointerException$/.test(v.name) ? '\uE002<error>' : isEngine(v) ? '<error>' : `${v.name}: ${text(String(v.message))}`
    if (v instanceof Promise) return 'Promise'
    if (v instanceof Map) return `Map {${[...v].map(([k, x]) => go(k) + ': ' + go(x)).join(', ')}}`
    if (v instanceof Set) return `Set {${[...v].map(go).join(', ')}}`
    if (ArrayBuffer.isView(v)) return `${v.constructor.name} [${[...new Uint8Array(v.buffer, v.byteOffset, Math.min(v.byteLength, 64))]}]`
    const name = v.constructor && v.constructor !== Object && v.constructor.name ? v.constructor.name + ' ' : ''
    return `${name}{${Object.keys(v).filter(k => !(name && typeof v[k] === 'function')).map(k => `${k}: ${go(v[k])}`).join(', ')}}`
  }
  // An error the engine or the GroovES runtime raised, rather than the method.
  const isEngine = e => e instanceof Error && !(e instanceof Stop) && (/^(TypeError|ReferenceError|(?:.*\.)?(?:NullPointer|MissingMethod|MissingProperty)Exception)$/.test(e.name) || /^(TypeError|ReferenceError)$/.test(e.constructor.name) || new RegExp(`^(?:${ENGINE.source})$`).test(e.message ?? ''))

  // What the globals are while the classes load: field values may ask anything of them.
  const anything = new Proxy(function () { }, { get: (t, p) => p === 'prototype' ? t.prototype : typeof p === 'symbol' || p === 'then' ? undefined : anything, apply: () => anything, construct: () => anything, set: () => true })

  // ---- one run ----
  async function run(trial, makeClasses, plan, turns) {
    rounds = 0; most = turns
    seed = Math.imul(trial + 1, 2654435761) | 0; happy = trial < 6
    log = []; queue = []; calls = {}; cache = new Map(); paths = new WeakMap(); fns = new WeakMap(); nFns = 0; dead = false
    const g = globalThis
    for (const k of Object.keys(g)) if (!plan.keep.has(k)) delete g[k]
    for (const n of plan.globals) { delete g[n]; if (n !== 'window') g[n] = anything }
    if (plan.globals.includes('window')) g.window = g
    const classes = makeClasses(), target = classes[plan.owner], it = plan.isStatic ? target : new target()
    for (const n of plan.globals) {
      const optional = fact('g:' + n).optional || (fact('g:' + n).tested && !present.has(n))
      delete g[n]
      if (optional && !happy && chance('global ' + n, 0.25)) continue
      const u = fact('g:' + n)
      let v = n === 'globalThis' || /^(window|self|top|parent)$/.test(n) ? g : u.called ? hostFn('g:' + n, n, n, 0) : present.has(n) || u.props.length ? host('g:' + n, n, 0) : property(n, n, 1)
      Object.defineProperty(g, n, { configurable: true, enumerable: false, get: () => v, set: x => { note(`set global ${n} =`, show(x)); v = x; callbacks(x, 'cb:.' + n) } })
    }
    let ended = false, last, stop
    const failed = e => { if (isEngine(e) && !ended) { ended = 'error'; stop = log.length } }   // what comes after an error on null is not compared
    lost = e => { if (dead || ended) return; log.push(`lost ${show(e)}`); failed(e) }
    const attempt = (what, f, silent) => {
      try { const v = f(); if (!silent) log.push(`${what} ${show(v)}`); last = v; return v } catch (e) {
        if (e instanceof Stop || dead) { ended = true; return }
        log.push(`${what === 'returns' ? '' : what + ' '}throws ${show(e)}`); failed(e); last = undefined
      }
    }
    // The rest of the class, and other classes in the file, are the mock's.
    for (const [c, statics] of Object.entries(plan.statics)) for (const [n, isMethod] of statics) if (!(c === plan.owner && n === plan.name && plan.isStatic)) put(classes[c], n, isMethod ? hostFn('.' + n, `${c}.${n}`, c, 0) : make('.' + n, `${c}.${n}`, 1))
    if (!plan.isStatic) for (const [n, isMethod] of plan.instance) if (n !== plan.name) put(it, n, isMethod ? hostFn('.' + n, `this.${n}`, 'this', 0) : make('.' + n, `this.${n}`, 1))
    log = []; queue = []; calls = {}
    const args = plan.params.map((_, i) => make('a:' + i, `arg${i}`, 0))
    if (!happy && trial % 11 === 10) args.pop()
    const f = it[plan.name], self = trial % 7 === 6 && !plan.isStatic ? host('other', 'other', 0) : it
    const out = attempt('returns', () => f.apply(self, args))
    let open = 0
    const follow = p => { if (p instanceof Promise) { open++; p.then(v => { open--; log.push(`resolves ${show(v)}`); callbacks(v, 'cb:return') }, e => { open--; if (e instanceof Stop) return void (ended = true); log.push(`rejects ${show(e)}`); failed(e) }) } }
    follow(out)
    callbacks(out, 'cb:return')
    for (let i = 0, idle = 0; i < 60 && !ended && idle < 3; i++) {
      await tick()
      if (ended) break
      const next = queue.shift()
      if (!next) { idle++; continue }
      idle = 0
      const [fn, name] = next, n = seen_(name)
      const key = `${name}:0` in keys ? name : 'cb:[]', values = [0, 1, 2].slice(0, Math.max(1, fn.length)).map(j => make(`${key}:${j}`, `${name}${n}:${j}`, 1))
      const drops = plan.drops.has(name.split(':')[1])
      attempt(`callback ${name}`, () => fn.apply(name.startsWith('cb:.') ? host('target', 'target', 0) : undefined, values), drops)
      if (!drops) follow(last)
      if (name === 'cb:return') callbacks(last, name)
    }
    await tick()
    if (!dead && !ended) {
      log.push(`args ${args.map(a => show(a)).join(', ')}`)
      const fields = (o, list) => list.filter(x => !x[1] && x[0] !== plan.name).map(([n]) => n + ': ' + show(o[n])).join(', ')
      if (!plan.isStatic) log.push(`fields ${fields(it, plan.instance)}`)
      for (const c in plan.statics) log.push(`fields of ${c} ${fields(classes[c], plan.statics[c])}`)
      log.push(`globals ${Object.keys(g).filter(k => !plan.keep.has(k)).map(k => k + ': ' + show(g[k])).join(', ')}`)
    }
    const result = { log: log.slice(0, stop), ended: rounds > most ? 'never' : dead ? 'limit' : ended }
    dead = true
    return result
    function seen_(n) { return calls['q ' + n] = (calls['q ' + n] ?? 0) + 1 }
  }
  function put(o, n, value) { try { Object.defineProperty(o, n, { value, writable: true, configurable: true, enumerable: true }) } catch { } }

  const T = 1798545600000, RealDate = Date   // the clock stands still
  globalThis.Date = class Date extends RealDate { constructor(...a) { if (a.length) super(...a); else super(T) } static now() { return T } }
  Math.random = () => 0.4375
  return {
    run,
    round: () => { if (dead || ++rounds > most) { dead = true; throw new Stop() } },
    lost: e => lost?.(e)   // a rejected promise nobody looked at
  }
}
