// Runtime support for AST transformations, categories and metaClass. Included when the source uses one.
if (!D$.$meta) (function(D){
  D.$meta = 1;
  var R = D.$r, str = R.str, slice = R.slice, isArr = Array.isArray, hasOwn = Object.prototype.hasOwnProperty;
  function def(o, n, v){ Object.defineProperty(o, n, { value: v, writable: true, configurable: true, enumerable: false }); }
  function create(C, args){ return new (Function.prototype.bind.apply(C, [null].concat(args)))(); }
  function raise(n, m){ throw new (R.exc(n))(m); }

  // ---- @ToString, @EqualsAndHashCode, @Sortable, @AutoClone, copyWith: methods on the prototype,
  // which a method the class writes itself replaces.
  D.data = function(C, o){ var P = C.prototype, t = o.str, e = o.eq, s = o.sort;
    function supFn(self, n){ var h = self.$sup && self.$sup[n]; if (h && h[0] === C) return h[1];
      var f = Object.getPrototypeOf(P)[n]; return typeof f === 'function' && f !== Object.prototype[n] ? f : null; }
    function sup(self, n){ var f = supFn(self, n); return f ? f.call(self) : n === 'toString' ? 'java.lang.Object@0' : 0; }
    if (t) def(P, 'toString', function(){ var x = this, out = [];
      t.p.forEach(function(k){ var v = x[k]; if (v == null && t.skipNull) return;
        v = v === x ? '(this)' : str(v); out.push(t.names ? k + ':' + v : v); });
      if (t.sup) out.push((t.names ? 'super:' : '') + sup(x, 'toString'));
      return t.n + '(' + out.join(', ') + ')'; });
    if (e) {
      def(P, 'equals', function(b){ var a = this; if (a === b) return true; if (!(b instanceof C) || !(a instanceof b.constructor || b instanceof a.constructor)) return false;
        if (e.sup) { var f = supFn(a, 'equals'); if (f && !f.call(a, b)) return false; }
        return e.p.every(function(k){ return D.eq(a[k], b[k]); }); });
      def(P, 'canEqual', function(b){ return b instanceof C; });
      def(P, 'hashCode', function(){ var a = this; return e.p.reduce(function(h, k){ return (Math.imul(31, h) + D.hash(a[k])) | 0; }, e.sup ? sup(a, 'hashCode') : 0); }); }
    if (s) {
      def(P, 'compareTo', function(b){ for (var i = 0; i < s.p.length; i++) { var c = R.cmp(this[s.p[i]], b[s.p[i]]); if (c) return s.rev ? -c : c; } return 0; });
      s.p.forEach(function(k){ C['comparatorBy' + D.capitalize(k)] = function(){ return function(a, b){ var c = R.cmp(a[k], b[k]); return s.rev ? -c : c; }; }; }); }
    if (o.clone) def(P, 'clone', function(){ var a = this, c = new C(); Object.keys(a).forEach(function(k){ if (typeof a[k] !== 'function' && k.charAt(0) !== '$') c[k] = D.clone(a[k]); }); return c; });
    if (o.named) C.$gsNamed = o.named;
    if (o.ro) def(P, '$ro', o.ro);
    if (o.copy) def(P, 'copyWith', function(m){ return copyWith(this, m); }); };

  // The parent's own closures hide what this class generates; put the generated ones back. A
  // bound function is one bindAll or a parent's regen put there, not a method the parent wrote.
  D.regen = function(self, C, names){ names.forEach(function(n){ var f = C.prototype[n];
    if (hasOwn.call(self, n) && self[n].name.indexOf('bound ') !== 0) { if (!self.$sup) def(self, '$sup', {}); self.$sup[n] = [C, self[n]]; } self[n] = f.bind(self); }); };

  // A list, map or set given to an @Immutable object is copied, and the copy cannot change.
  D.frozen = function(x){ return isArr(x) || R.isPlain(x) || x instanceof Set ? R.immut(D.clone(x)) : x; };

  // new T(a: 1) for a class whose constructor takes its properties in order; the setters otherwise.
  D.make = function(C, m){ if (C.$gsRec || C.$gsNamed) return create(C, (C.$gsRec || C.$gsNamed).map(function(k){ return hasOwn.call(m, k) ? m[k] : undefined; }));
    return D.init(new C(), m); };

  // copyWith(name: v, 'address.city': v), and copyWith { name = v; address.city = old.address.city.reverse() }.
  function copyWith(o, m){ if (typeof m === 'function') { var set = {}; D.with(node(o, '', set, o), m); m = set; }
    var top = {}, nested = {}, names = Object.keys(m); if (!names.length) return o;
    names.forEach(function(k){ var i = k.indexOf('.'); if (i < 0) top[k] = m[k]; else { var h = k.slice(0, i); (nested[h] || (nested[h] = {}))[k.slice(i + 1)] = m[k]; } });
    Object.keys(nested).forEach(function(k){ top[k] = copyWith(o[k], nested[k]); });
    var comps = o.constructor.$gsRec || o.constructor.$gsNamed; if (!comps) raise('IllegalArgumentException', o.constructor.name + ' has no copyWith');
    return create(o.constructor, comps.map(function(k){ return hasOwn.call(top, k) ? top[k] : o[k]; })); }
  function node(o, path, set, root){ return new Proxy({}, {
    has: function(t, k){ return typeof k === 'string' && (k === 'old' && !path || k in o); },
    get: function(t, k){ if (typeof k !== 'string') return undefined; if (k === 'old' && !path) return root;
      if (k.charAt(0) === '$' || !(k in o) || typeof o[k] === 'function' || k === 'constructor') return undefined;
      var v = o[k], p = path + k; if (v !== null && typeof v === 'object' && typeof v.$gsBind === 'function') return node(v, p + '.', set, root);
      return new Leaf(v, function(f){ set[p] = f(v); }); },
    set: function(t, k, v){ set[path + k] = v; return true; } }); }
  function Leaf(v, m){ this.value = v; this.modify = m; }
  Leaf.prototype.toString = function(){ return str(this.value); };
  D.with = function(o, f){ var pd = f.delegate, ps = f.resolveStrategy; f.delegate = o; f.resolveStrategy = 1; try { return f(o); } finally { f.delegate = pd; f.resolveStrategy = ps; } };

  // ---- @Singleton, @Lazy, @Memoized, @NullCheck, @Builder
  D.singleton = function(C, name, strict){ var one, making = false, P = C.prototype, init = P.$gsInit;
    if (strict) def(P, '$gsInit', function(){ if (!making) raise('RuntimeException', "Can't instantiate singleton " + C.name + '. Use ' + C.name + '.' + name); return init.apply(this, arguments); });
    function get(){ if (!one) { making = true; try { one = new C(); } finally { making = false; } } return one; }
    Object.defineProperty(C, name, { get: get, configurable: true }); C['get' + D.capitalize(name)] = get; };
  D.lazy = function(o, n, f){ var v, done = false; Object.defineProperty(o, n, { configurable: true, enumerable: true,
    get: function(){ if (!done) { v = f(); done = true; } return v; }, set: function(x){ v = x; done = true; } }); };
  D.memo = function(f){ var fast = new Map(), slow = []; return function(){ var a = slice(arguments), k = '', i, v;
    for (i = 0; i < a.length && k !== null; i++) k = a[i] !== null && typeof a[i] === 'object' ? null : k + typeof a[i] + ':' + String(a[i]).length + ':' + String(a[i]) + '|';
    if (k !== null) { if (!fast.has(k)) { v = f.apply(this, a); fast.set(k, v); } return fast.get(k); }
    for (i = 0; i < slow.length; i++) if (R.eqList(slow[i][0], a)) return slow[i][1];
    v = f.apply(this, a); slow.push([a, v]); return v; }; };
  D.nonNull = function(){ for (var i = 0; i < arguments.length; i += 2) if (arguments[i + 1] == null) raise('IllegalArgumentException', arguments[i] + ' cannot be null'); };
  D.builder = function(C, names, prefix, make, build){ function Builder(){ var b = this, m = {};
      names.forEach(function(n){ b[prefix ? prefix + D.capitalize(n) : n] = function(v){ m[n] = v; return b; }; }); b[build] = function(){ return D.make(C, m); }; }
    C[make] = function(){ return new Builder(); }; };
  D.fluent = function(C, names, prefix){ names.forEach(function(n){ def(C.prototype, prefix ? prefix + D.capitalize(n) : n, function(v){ this[n] = v; return this; }); }); };

  // ---- @Delegate: every method of the field's type the object does not have itself.
  var LISTS = ['size', 'isEmpty', 'contains', 'containsAll', 'iterator', 'toArray', 'add', 'addAll', 'remove', 'removeAll', 'removeIf', 'retainAll', 'clear', 'get', 'set', 'indexOf', 'lastIndexOf', 'subList',
    'getAt', 'putAt', 'leftShift', 'stream', 'forEach', 'sort', 'push', 'pop', 'first', 'last'];
  var KINDS = { List: LISTS, Map: ['size', 'isEmpty', 'containsKey', 'containsValue', 'get', 'put', 'remove', 'putAll', 'clear', 'keySet', 'values', 'entrySet', 'getAt', 'putAt', 'getOrDefault', 'each', 'collect', 'find', 'findAll', 'any', 'every'],
    Date: ['getTime', 'setTime', 'before', 'after', 'format'], String: ['length', 'charAt', 'substring', 'toUpperCase', 'toLowerCase', 'contains', 'startsWith', 'endsWith', 'indexOf', 'replace', 'trim', 'split', 'isEmpty'] };
  D.delegate = function(self, f, kind, names, props){
    (KINDS[kind] || names).forEach(function(n){ if (typeof self[n] === 'function' && self[n] !== Object.prototype[n]) return;
      def(self, n, function(){ var t = self[f], a = slice(arguments); return typeof D[n] === 'function' && typeof t[n] !== 'function' ? D[n].apply(D, [t].concat(a)) : D.mc(t, n, a); }); });
    if (kind === 'Map' && !self.propertyMissing) def(self, 'propertyMissing', function(p, v){ return arguments.length > 1 ? D.putAt(self[f], p, v) : R.gp(self[f], p); });
    (props || []).forEach(function(p){ if (!(p in self)) Object.defineProperty(self, p, { configurable: true, enumerable: false, get: function(){ return R.gp(self[f], p); }, set: function(v){ D.pset(self[f], p, v); } }); }); };

  // ---- use(Category) { }, and what is added through a metaClass. Both are asked before the
  // object's own methods, and only once something has been added.
  var CATS = [], META = [], ONE = new WeakMap();
  function typeOk(t, o){ if (t == null) return true; if (typeof t === 'function') return o instanceof t(); return D.isa(o, t); }
  function fits(C, o){ var t = R.tok(C); return t ? (t === 'Object' || D.isa(o, t)) : o instanceof C || o === C; }
  function hooks(){ D.$x = CATS.length || META.length || ONE.$any ? callHook : null; D.$xp = D.$x ? propHook : null; }
  function owned(f, o, a){ var pd = f.delegate, r; f.delegate = o; try { r = f.apply(o, a.length ? a : [undefined]); } finally { f.delegate = pd; } return { v: r === undefined ? null : r }; }
  function extra(o, n){ var i, m = o !== null && typeof o === 'object' ? ONE.get(o) : null; if (m && hasOwn.call(m, n)) return m[n];
    for (i = META.length - 1; i >= 0; i--) if (hasOwn.call(META[i].m, n) && typeof o !== 'function' && fits(META[i].C, o)) return META[i].m[n];
    return undefined; }
  function callHook(o, n, a){ for (var i = CATS.length - 1; i >= 0; i--) { var c = CATS[i], t = c.m[n];
      if (t !== undefined && typeOk(t[0], o)) return { v: c.self ? c.C[n].apply(o, a) : c.C[n].apply(c.C, [o].concat(a)) }; }
    var f = extra(o, n); return typeof f === 'function' ? owned(f, o, a) : null; }
  function propHook(o, p){ var g = 'get' + D.capitalize(p), r = callHook(o, g, []); if (r) return r.v; r = extra(o, p); return r === undefined || typeof r === 'function' ? undefined : r; }
  D.use = function(cats, f){ var n = CATS.length; cats.forEach(function(c){ CATS.push({ C: c[0], m: c[1], self: c[2] }); }); hooks();
    try { return f(); } finally { CATS.length = n; hooks(); } };
  function Meta(o){ def(this, '$o', o); }
  Object.defineProperty(Meta.prototype, 'methods', { get: function(){ return R.methodsOf(this.$o); } });
  Object.defineProperty(Meta.prototype, 'static', { get: function(){ var o = this.$o, t = R.tok(o); if (t && t !== 'Object') { if (!R.STATICS[t]) R.STATICS[t] = {}; return R.STATICS[t]; } return new Statics(o); } });
  function Statics(C){ def(this, 'setProperty', function(n, f){ C[n] = typeof f === 'function' ? function(){ return owned(f, C, slice(arguments)).v; } : f; }); }
  Meta.prototype.setProperty = function(n, v){ var o = this.$o, i;
    if (R.isClass(o) || R.tok(o)) { for (i = 0; i < META.length && META[i].C !== o; i++); if (i === META.length) META.push({ C: o, m: {} }); META[i].m[n] = v; }
    else { var m = ONE.get(o); if (!m) ONE.set(o, m = {}); m[n] = v; ONE.$any = true; }
    hooks(); };
  Meta.prototype.respondsTo = function(o, n){ if (n === undefined) { n = o; o = this.$o; } return typeof o[n] === 'function' || typeof extra(o, n) === 'function' || typeof (o.prototype || {})[n] === 'function' ? [{ name: n }] : []; };
  Meta.prototype.hasProperty = function(o, n){ if (n === undefined) { n = o; o = this.$o; } return R.dgHas(o, n) ? { name: n } : null; };
  Meta.prototype.invokeMethod = function(o, n, a){ return D.mc(o, n, isArr(a) ? a : a == null ? [] : [a]); };
  Meta.prototype.getMetaMethod = function(n){ var o = this.$o; return typeof o[n] === 'function' ? { name: n, invoke: function(x, a){ return o[n].apply(x, a || []); } } : null; };
  D.$mc = function(o){ return new Meta(o); };

  // ---- @Log and its relatives write to the console.
  D.log = function(name){ function out(level){ return function(m){ var a = slice(arguments, 1), t = str(m).replace(/\{\}/g, function(w){ return a.length ? str(a.shift()) : w; });
      var x = [name + ': ' + t].concat(a); console[level].apply(console, x); }; }
    var l = {}; ['trace', 'debug', 'fine', 'finer', 'finest', 'config'].forEach(function(n){ l[n] = out(console.debug ? 'debug' : 'log'); });
    l.info = out('info'); l.warn = l.warning = out('warn'); l.error = l.severe = l.fatal = out('error');
    ['Trace', 'Debug', 'Info', 'Warn', 'Error'].forEach(function(n){ l['is' + n + 'Enabled'] = function(){ return true; }; l[n.toLowerCase() + 'Enabled'] = true; }); l.name = name; return Object.create(l); };
})(D$);
