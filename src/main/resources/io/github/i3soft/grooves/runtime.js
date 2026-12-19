// GroovES runtime (no grooscript gs.*; iOS 13.0 / old-WebView safe). $v guards against an older copy already on the page.
var D$ = (typeof D$ !== 'undefined' && D$.$v >= 2) ? D$ : (function(){
  var isArr = Array.isArray;
  function isPlain(x){ if (x == null || typeof x !== 'object') return false;
    var p = Object.getPrototypeOf(x); return p === Object.prototype || p === null; }
  function truthy(x){ if (x == null) return false; if (isArr(x)) return x.length > 0;
    if (typeof x === 'string') return x.length > 0; if (typeof x === 'number') return x !== 0;
    if (isPlain(x)) return Object.keys(x).length > 0;
    // An EMPTY collection is falsey in Groovy, and `as Set` / new HashSet() are real JS
    // Sets, which are neither arrays nor plain objects -- so an empty one read TRUE [v4m58].
    if (typeof Set !== 'undefined' && (x instanceof Set || x instanceof Map)) return x.size > 0;
    if (typeof x === 'object' && typeof x.$gsBind === 'function' && typeof x.asBoolean === 'function') return !!x.asBoolean();
    return !!x; }
  function eq(a,b){ if (a === b) return true; if (a == null || b == null) return a == b;
    // A Set is UNORDERED, and JSON.stringify renders EVERY Set as {} -- so the structural
    // branch below made ([1] as Set) == ([2] as Set) true. Compare membership [v4m58].
    if (typeof Set !== 'undefined' && (a instanceof Set || b instanceof Set)) {
      if (!(a instanceof Set) || !(b instanceof Set) || a.size !== b.size) return false;
      var same = true; a.forEach(function(v){ if (same && !b.has(v)) same = false; }); return same; }
    if (typeof a === 'object' && typeof b === 'object') {
      // An instance of an emitted class is equal by its own equals(), else only to itself --
      // Groovy's rule. Structural comparison is for maps and lists.
      if (typeof a.$gsBind === 'function') return typeof a.equals === 'function' ? !!a.equals(b) : false;
      try { return JSON.stringify(a) === JSON.stringify(b); } catch(e) { return false; } }
    return a == b; }
  function cmp(a,b){ if (a == null && b == null) return 0; if (a == null) return -1; if (b == null) return 1;
    if (typeof a === 'object' && !isArr(a) && typeof a.compareTo === 'function') return a.compareTo(b);
    return a < b ? -1 : (a > b ? 1 : 0); }
  // Groovy's decimal literals are BigDecimal, so 0.1 + 0.2 is 0.3. A double keeps 15
  // significant digits exactly; rounding a fractional result to that drops the binary noise.
  // Done in arithmetic: scale to a 15-digit integer, round, divide back by an exact power of
  // ten. The scaled value is within 0.0625 of exact, so a fraction that close to the rounding
  // point, and magnitudes outside 1e-7..1e15, take toPrecision instead. Same result either
  // way; the string round trip costs four to ten times as much.
  var P10 = [1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15,
    1e16, 1e17, 1e18, 1e19, 1e20, 1e21];
  function fix(r){ return (r === Math.floor(r) || r !== r) ? r : fixFraction(r); }   // small, so it inlines
  function fixFraction(r){ var a = r < 0 ? -r : r;
    if (a >= 1e15 || a < 1e-7) return isFinite(r) ? +r.toPrecision(15) : r;
    var k = a < 1 ? (a < 1e-4 ? (a < 1e-6 ? 21 : a < 1e-5 ? 20 : 19) : (a < 1e-2 ? (a < 1e-3 ? 18 : 17) : (a < 1e-1 ? 16 : 15)))
      : a < 1e4 ? (a < 1e2 ? (a < 10 ? 14 : 13) : (a < 1e3 ? 12 : 11))
      : a < 1e8 ? (a < 1e6 ? (a < 1e5 ? 10 : 9) : (a < 1e7 ? 8 : 7))
      : a < 1e12 ? (a < 1e10 ? (a < 1e9 ? 6 : 5) : (a < 1e11 ? 4 : 3))
      : (a < 1e13 ? 2 : a < 1e14 ? 1 : 0);
    var s = P10[k], p = a * s, n = Math.floor(p), f = p - n;
    if (f > 0.43 && f < 0.57) return +r.toPrecision(15);
    if (f >= 0.5) n++;
    return r < 0 ? -(n / s) : n / s; }
  function isClass(f){ return typeof f === 'function' && /^class[\s{]/.test(Function.prototype.toString.call(f)); }
  function slice(a, n){ return Array.prototype.slice.call(a, n || 0); }
  // ---- Exceptions. Each Java exception name is a real JS class, built on first use, in
  // Java's own hierarchy -- so `catch (IllegalStateException e)` can tell what it caught.
  var EXP = { Exception:'Throwable', RuntimeException:'Exception', IllegalArgumentException:'RuntimeException',
    IllegalStateException:'RuntimeException', NullPointerException:'RuntimeException', ArithmeticException:'RuntimeException',
    ClassCastException:'RuntimeException', IndexOutOfBoundsException:'RuntimeException', UnsupportedOperationException:'RuntimeException',
    ConcurrentModificationException:'RuntimeException', NoSuchElementException:'RuntimeException', SecurityException:'RuntimeException',
    NumberFormatException:'IllegalArgumentException', ArrayIndexOutOfBoundsException:'IndexOutOfBoundsException',
    StringIndexOutOfBoundsException:'IndexOutOfBoundsException', IOException:'Exception', FileNotFoundException:'IOException',
    InterruptedException:'Exception', TimeoutException:'Exception', CloneNotSupportedException:'Exception', ParseException:'Exception',
    GroovyRuntimeException:'RuntimeException', MissingMethodException:'GroovyRuntimeException', MissingPropertyException:'GroovyRuntimeException',
    GroovyCastException:'ClassCastException', Error:'Throwable', AssertionError:'Error', PowerAssertionError:'AssertionError',
    VirtualMachineError:'Error', StackOverflowError:'VirtualMachineError', OutOfMemoryError:'VirtualMachineError', LinkageError:'Error',
    NoSuchMethodError:'LinkageError', NoSuchFieldError:'LinkageError', NotImplementedError:'Error' };
  var EXPKG = { IOException:'java.io.', FileNotFoundException:'java.io.', NoSuchElementException:'java.util.',
    ConcurrentModificationException:'java.util.', TimeoutException:'java.util.concurrent.', ParseException:'java.text.',
    GroovyRuntimeException:'groovy.lang.', MissingMethodException:'groovy.lang.', MissingPropertyException:'groovy.lang.',
    GroovyCastException:'org.codehaus.groovy.runtime.typehandling.', PowerAssertionError:'org.codehaus.groovy.runtime.powerassert.' };
  var hasOwn = Object.prototype.hasOwnProperty;
  class Throwable extends Error {
    constructor(){ super(); if (hasOwn.call(new.target, '$exN')) this.$gsInit.apply(this, arguments); }
    $gsBind(){}
    $gsInit(m, c){ if (m instanceof Error && c === undefined) { c = m; m = String(m); }
      this.message = (m === undefined || m === null) ? null : str(m); this.cause = (c === undefined) ? null : c; }
    getMessage(){ return this.message; }
    getLocalizedMessage(){ return this.message; }
    getCause(){ return this.cause; }
    printStackTrace(){ if (typeof console !== 'undefined' && console.error) console.error(this.stack || String(this)); }
    get name(){ var C = this.constructor; return hasOwn.call(C, '$exN') ? (EXPKG[C.$exN] || 'java.lang.') + C.$exN : C.name; }
    toString(){ return this.name + (this.message == null ? '' : ': ' + this.message); }
  }
  Throwable.$exN = 'Throwable';
  var EXC = { Throwable: Throwable };
  function exc(n){ var C = EXC[n]; if (C) return C;
    var P = exc(EXP[n] || (/Error$/.test(n) ? 'Error' : 'RuntimeException'));
    C = class extends P {}; C.$exN = n; Object.defineProperty(C, 'name', { value: n }); EXC[n] = C; return C; }
  function excIsa(x, t){ if (x == null) return false;
    if (!(x instanceof Error)) return t === 'Throwable' || t === 'Exception';   // a thrown string or plain object
    if (t === 'Throwable') return true;
    if (x instanceof Throwable) return x instanceof exc(t);
    // an error the JavaScript engine raised itself
    if (t === 'Exception' || t === 'RuntimeException') return true;
    if (t === 'NullPointerException' || t === 'MissingMethodException' || t === 'MissingPropertyException') return x instanceof TypeError || x instanceof ReferenceError;
    if (t === 'StackOverflowError') return x instanceof RangeError;
    return false; }
  // ---- Closures: a delegate is a property of the function; the emitter names a closure
  // (_c1, _c2 ...) only when its body has a name the delegate might own.
  function chainOf(c){ return isArr(c) ? c : [c]; }
  function dgHas(d, n){ if (d == null || (typeof d !== 'object' && typeof d !== 'function')) return false;
    if (n in d) return true; var c = n.charAt(0).toUpperCase() + n.slice(1);
    return typeof d['get' + c] === 'function' || typeof d.propertyMissing === 'function' || typeof d.getProperty === 'function'; }
  function dgCan(d, n){ return d != null && (typeof d === 'object' || typeof d === 'function') &&
    (typeof d[n] === 'function' || typeof d.methodMissing === 'function'); }
  function hasStatic(C, n){ for (var c = C; c && c !== Function.prototype; c = Object.getPrototypeOf(c))
    if (hasOwn.call(c, n) && typeof c[n] === 'function') return true; return false; }
  function rangeStr(g){ return str(g[0]) + (g[2] ? '<' : '') + '..' + (g[3] ? '<' : '') + str(g[1]); }
  var pbuf = '', phook = false;
  function pint(x, r){ var n = parseInt(String(x).trim(), r || 10);
    if (isNaN(n) || !/^[+-]?[0-9a-zA-Z]+$/.test(String(x).trim())) throw new (exc('NumberFormatException'))('For input string: "' + x + '"'); return n; }
  function pnum(x){ var n = Number(String(x).trim());
    if (isNaN(n) || String(x).trim() === '') throw new (exc('NumberFormatException'))('For input string: "' + x + '"'); return n; }
  // java.lang.StringBuilder / StringBuffer / java.io.StringWriter.
  class SB { constructor(s){ this.s = (s == null || typeof s === 'number') ? '' : String(s); }
    append(x){ this.s += str(x); return this; } leftShift(x){ return this.append(x); } write(x){ this.s += str(x); }
    print(x){ this.s += str(x); } println(x){ this.s += (arguments.length ? str(x) : '') + '\n'; }
    toString(){ return this.s; } length(){ return this.s.length; } size(){ return this.s.length; } isEmpty(){ return this.s.length === 0; }
    insert(i, x){ this.s = this.s.slice(0, i) + str(x) + this.s.slice(i); return this; }
    reverse(){ this.s = this.s.split('').reverse().join(''); return this; }
    setLength(n){ this.s = this.s.slice(0, n); } charAt(i){ return this.s.charAt(i); } indexOf(x){ return this.s.indexOf(x); }
    deleteCharAt(i){ this.s = this.s.slice(0, i) + this.s.slice(i + 1); return this; }
    delete(a, b){ this.s = this.s.slice(0, a) + this.s.slice(b); return this; }
    replace(a, b, x){ this.s = this.s.slice(0, a) + str(x) + this.s.slice(b); return this; }
    substring(a, b){ return b === undefined ? this.s.substring(a) : this.s.substring(a, b); } getBuffer(){ return this; } }
  // Stand-ins for the Java classes Groovy code names directly.
  var J = {
    Integer: { MAX_VALUE: 2147483647, MIN_VALUE: -2147483648, parseInt: pint, valueOf: function(x, r){ return typeof x === 'number' ? Math.trunc(x) : pint(x, r); },
      toString: function(x, r){ return r ? Number(x).toString(r) : String(x); }, compare: cmp, max: Math.max, min: Math.min, sum: function(a, b){ return a + b; },
      signum: function(x){ return x > 0 ? 1 : (x < 0 ? -1 : 0); }, toBinaryString: function(x){ return (x >>> 0).toString(2); }, toHexString: function(x){ return (x >>> 0).toString(16); } },
    Double: { MAX_VALUE: Number.MAX_VALUE, MIN_VALUE: Number.MIN_VALUE, NaN: NaN, POSITIVE_INFINITY: Infinity, NEGATIVE_INFINITY: -Infinity,
      parseDouble: pnum, valueOf: pnum, isNaN: function(x){ return x !== x; }, toString: function(x){ return String(x); }, compare: cmp, max: Math.max, min: Math.min },
    Boolean: { TRUE: true, FALSE: false, parseBoolean: function(x){ return String(x).toLowerCase() === 'true'; }, valueOf: function(x){ return x === true || String(x).toLowerCase() === 'true'; } },
    Character: { isDigit: function(c){ return /^[0-9]$/.test(c); }, isLetter: function(c){ return c.toLowerCase() !== c.toUpperCase(); },
      isLetterOrDigit: function(c){ return /^[0-9]$/.test(c) || c.toLowerCase() !== c.toUpperCase(); }, isWhitespace: function(c){ return /^\s$/.test(c); },
      isUpperCase: function(c){ return c !== c.toLowerCase(); }, isLowerCase: function(c){ return c !== c.toUpperCase(); },
      toUpperCase: function(c){ return String(c).toUpperCase(); }, toLowerCase: function(c){ return String(c).toLowerCase(); },
      getNumericValue: function(c){ return parseInt(c, 36); }, valueOf: function(c){ return c; } },
    System: { currentTimeMillis: function(){ return Date.now(); },
      nanoTime: function(){ return Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) * 1e6); },
      getProperty: function(k, d){ return d === undefined ? null : d; }, getenv: function(){ return null; }, lineSeparator: function(){ return '\n'; },
      identityHashCode: function(){ return 0; },
      out: { println: function(x){ console.log(arguments.length ? str(x) : ''); }, print: function(x){ D.print(str(x)); },
        printf: function(f){ D.print(D.fmt(f, slice(arguments, 1))); } },
      err: { println: function(x){ console.error(arguments.length ? str(x) : ''); }, print: function(x){ console.error(str(x)); } } },
    Arrays: { asList: function(){ return slice(arguments); }, toString: function(a){ return str(a); }, sort: function(a){ return a.sort(cmp); },
      fill: function(a, v){ for (var i = 0; i < a.length; i++) a[i] = v; }, copyOf: function(a, n){ var r = a.slice(0, n); while (r.length < n) r.push(null); return r; } },
    Collections: { emptyList: function(){ return []; }, emptyMap: function(){ return {}; }, emptySet: function(){ return new Set(); },
      singletonList: function(x){ return [x]; }, unmodifiableList: function(x){ return x; }, unmodifiableMap: function(x){ return x; },
      unmodifiableSet: function(x){ return x; }, sort: function(l, c){ return D.sort(l, c); }, reverse: function(l){ l.reverse(); },
      max: function(l){ return D.max(l); }, min: function(l){ return D.min(l); } },
    Objects: { equals: eq, isNull: function(x){ return x == null; }, nonNull: function(x){ return x != null; },
      requireNonNull: function(x, m){ if (x == null) throw new (exc('NullPointerException'))(m); return x; },
      toString: function(x, d){ return x == null && d !== undefined ? d : str(x); } },
    Closure: { OWNER_FIRST: 0, DELEGATE_FIRST: 1, OWNER_ONLY: 2, DELEGATE_ONLY: 3, TO_SELF: 4, IDENTITY: function(x){ return x; } },
    StringBuilder: SB, StringBuffer: SB, StringWriter: SB
  };
  J.Long = Object.assign({}, J.Integer, { MAX_VALUE: 9223372036854775807, MIN_VALUE: -9223372036854775808, parseLong: pint });
  J.Short = J.Integer; J.Byte = J.Integer; J.BigInteger = Object.assign({}, J.Integer, { ZERO: 0, ONE: 1, TEN: 10 });
  J.Float = Object.assign({}, J.Double, { parseFloat: pnum });
  J.BigDecimal = Object.assign({}, J.Double, { ZERO: 0, ONE: 1, TEN: 10 });
  function entries(m){ var r = [], k; for (k in m) if (Object.prototype.hasOwnProperty.call(m, k)) r.push({key: k, value: m[k]}); return r; }
  function callE(f, e, i){ return f.length >= 2 ? f(e.key, e.value, i) : f(e, i); }
  // A closure with several parameters handed a LIST of that many elements receives it
  // spread, as Groovy does: [[1, 2], [3, 4]].each { a, b -> }. Any other element keeps
  // (value, index), which Groovy rejects and existing callers rely on.
  function call1(f, v, i){ return f.length >= 2 ? (isArr(v) && v.length === f.length ? f.apply(null, v) : f(v, i)) : f(v); }
  // receivers with their OWN method (or Groovy methodMissing -- o-broker proxies!) win
  function own(x, n){ if (x == null || isArr(x) || typeof x === 'string') return false;
    if (typeof x[n] === 'function') return true;  // plain-object accessor (o.dcMessage -> {find,findAll,new...}) delegates to its real method, not GDK map-collection logic
    return !isPlain(x) && typeof x.methodMissing === 'function'; }
  // Built-ins every JS function carries. The static-through-instance fallback must skip
  // these: gs.map's minified ctor `q` has .length = 0 (arity), which made
  // `graphData.length == 0` true on a NON-empty map (RXME Admin dashboard breaker).
  // 'caller'/'arguments' also THROW on access for strict-mode class constructors.
  var FN_BUILTINS = { length: 1, name: 1, prototype: 1, caller: 1, arguments: 1 };
  // forward ALL original call args (D$ helper signatures are narrower than e.g.
  // forerunner's find(query, options, cb)); fall back to methodMissing dispatch
  // Groovy OPERATOR OVERLOADING: a class defining plus/minus/multiply/div/mod/leftShift/
  // rightShift takes precedence over the built-in rule for that operator [v4m55].
  // Deliberately NOT own(): own() also accepts methodMissing, which would turn `proxy + x`
  // into a remote `plus` call on the o broker. Maps and arrays keep their own semantics.
  function opOv(a, n){ return a != null && typeof a === 'object' && !isArr(a) && !isPlain(a) &&
    !(a instanceof Date) && !(a instanceof Set) && typeof a[n] === 'function'; }
  function ownCall(c, n, args){ var rest = Array.prototype.slice.call(args, 1); var f = c[n];
    if (typeof f === 'function') return f.apply(c, rest);
    var r = c.methodMissing(n, rest);
    return (r === undefined || r === null) ? c : r; }  // gs parity: proxies chain (.add(x).do())
  var GETTERS = new Map();   // property name -> ['getName', 'isName']
  function gp(o,p){ if (o == null) return null;
    // Groovy IMPLICIT SPREAD: list.foo means list*.foo. A REAL List property still wins --
    // [1,2].size is 2, not [null,null] -- but a METHOD name does not ([[a:1]].keySet is
    // [null] in real Groovy). A missing key on an element yields null, so
    // [[a:1],[b:2]].a is [1, null], and it chains: [[a:[b:1]]].a.b is [1] [v4m43].
    if (isArr(o)) { if (p === 'size') return o.length;
      var _av = o[p]; if (_av !== undefined) return _av;
      if (o.$rg && (p === 'from' || p === 'to')) return o.length ? (p === 'from' ? o[0] : o[o.length - 1]) : o.$rg[p === 'from' ? 0 : 1];
      if (o.$m && (p === 'count')) return o.length;
      return o.map(function(_e){ return _e == null ? null : gp(_e, p); }); }
    var obj = typeof o === 'object', v;
    if (obj && isPlain(o)) {   // a map: the key, or its withDefault value
      v = o[p]; if (v === undefined && o.$dflt && typeof p === 'string') { v = o.$dflt(p); o[p] = v; }
      return v; }
    if (obj && typeof o.getProperty === 'function') return o.getProperty(p);
    v = o[p];
    if (typeof o === 'function') {   // a closure's own properties
      if (p === 'maximumNumberOfParameters') return o.$max !== undefined ? o.$max : o.length;
      if (p === 'parameterTypes') return new Array(o.length);
      if (p === 'delegate' || p === 'resolveStrategy' || p === 'owner' || p === 'thisObject') return v === undefined ? null : v;
      return v; }
    if (v === undefined && p === 'properties' && typeof o.$gsBind === 'function') { var pr = {};
      Object.keys(o).forEach(function(k){ if (typeof o[k] !== 'function' && k.charAt(0) !== '$') pr[k] = o[k]; }); return pr; }
    // map.withDefault { }: a missing key is computed, stored and returned
    if (v === undefined && o.$dflt && typeof p === 'string') { v = o.$dflt(p); o[p] = v; return v; }
    // Groovy reads a property THROUGH ITS GETTER whenever one exists: o.foo IS o.getFoo() /
    // o.isFoo(), and a bare field read only when neither is defined. Preferring the field
    // and falling back to the getter only when it was undefined returned the RAW field for
    // every class carrying both -- a silent wrong answer, never an error [v4m58]. It also
    // keeps working for the no-such-field cases it always handled (Date.time -> getTime(),
    // map.empty -> isEmpty()). Maps (isPlain) and arrays keep key/index semantics, and a
    // non-string key -- subscripts route here too -- can never name a getter.
    if (obj && typeof p === 'string' && p.length > 0) {
      var _gn = GETTERS.get(p);
      if (!_gn) { var _gc = p.charAt(0).toUpperCase() + p.slice(1);
        if (GETTERS.size > 4096) GETTERS.clear();   // keys can be data, so the cache is bounded
        GETTERS.set(p, _gn = ['get' + _gc, 'is' + _gc]); }
      var _gg = o[_gn[0]]; if (typeof _gg === 'function') return _gg.call(o);
      var _gi = o[_gn[1]]; if (typeof _gi === 'function') return _gi.call(o);
      if (v === undefined) {
        // Groovy resolves statics through instances (startupParams.staticField) -- but only
        // USER statics, never Function built-ins (length/name/prototype/...)
        if (o.constructor && !FN_BUILTINS[p] && o.constructor[p] !== undefined) return o.constructor[p];
        // Groovy propertyMissing hook (the o broker/ObjectFinder resolves services this way)
        if (typeof o.propertyMissing === 'function') return o.propertyMissing(p);
      }
    }
    return v; }
  // Every collection GDK helper funnels through here. JS Set/Map (Groovy HashSet/HashMap
  // ctors) MUST spread to elements -- the [c] fallback wrapped a whole Set so
  // `topicsSet.sort().collect { it.toLowerCase() }` saw the SET as the element (v4m29).
  function toArr(c){ if (c == null) return []; if (isArr(c)) return c; if (typeof c === 'string') return c.split('');
    if (c instanceof Set) return Array.from(c);
    if (c instanceof Map) { var r = []; c.forEach(function(v,k){ r.push({key: k, value: v}); }); return r; }
    if (isPlain(c)) return entries(c);
    if (typeof c === 'object' && (typeof c.iterator === 'function' || (c.constructor && c.constructor.$gsRec))) return D.iter(c);
    return [c]; }
  function str(x){ if (x == null) return 'null'; if (typeof x === 'string') return x;
    if (isArr(x)) { if (x.$rg) return rangeStr(x.$rg); return '[' + x.map(str).join(', ') + ']'; }
    if (isPlain(x)) { var ks = Object.keys(x); if (!ks.length) return '[:]';
      return '[' + ks.map(function(k){ return k + ':' + str(x[k]); }).join(', ') + ']'; }
    // Groovy prints a Set like a list; String(set) is the useless "[object Set]" [v4m58].
    if (typeof Set !== 'undefined' && x instanceof Set) return '[' + Array.from(x).map(str).join(', ') + ']';
    return String(x); }
  // Mirrors the emitter's GDK_ROUTED set. The emitter rewrites these to D$.<name> when it
  // can see the call site, but dynamic dispatch (notably list*.foo()) arrives at mc instead,
  // so mc needs the same routing as a last resort before it gives up [v4m44].
  var GDKN = { each:1, eachWithIndex:1, collect:1, findAll:1, find:1, any:1, every:1, sum:1,
    inject:1, join:1, contains:1, containsKey:1, keySet:1, values:1, size:1, length:1, sort:1,
    unique:1, first:1, last:1, reverse:1, flatten:1, collectMany:1, min:1, max:1, count:1,
    groupBy:1, take:1, drop:1, add:1, addAll:1, putAll:1, remove:1, removeAll:1, clear:1, replaceAll:1,
    tokenize:1, padLeft:1, padRight:1, isNumber:1, toInteger:1, toFloat:1, toDouble:1,
    toBoolean:1, times:1, capitalize:1, uncapitalize:1, indexOf:1, lastIndexOf:1 };
  var BOUND = new WeakMap();   // prototype -> [name, method, ...] for bindAll
  var D = {
    truthy: truthy, eq: eq, cmp: cmp, str: str, isPlain: isPlain,
    gp: gp,
    sp: function(o,k){ if (o == null) return null; var v = gp(o,k); return v === undefined ? null : v; },
    // `x.await()` receiver [v4m50]: o-broker call proxies (OObject/NestedO) carry an @GsNative
    // await() that returns a Promise; a Promise (Promise.all([..]).await()) or plain value
    // is awaited as-is. Checked on `await`, not `then` -- OObject has its own then().
    aw: function(x){ if (x != null && typeof x.await === 'function') return x.await(); return x; },
    // Groovy shallow clone (VueComponent.notify: `notifyParams.clone() << map`) [v4m28].
    // Own clone() wins (gs maps carry one); arrays slice; plain maps shallow-copy.
    clone: function(x){ if (x == null) return null;
      if (isArr(x)) return x.slice();
      if (typeof x === 'object' && typeof x.clone === 'function') return x.clone();
      if (x instanceof Date) return new Date(x.getTime());
      if (isPlain(x)) return Object.assign({}, x);
      return x; },
    // Groovy String.capitalize/uncapitalize (no JS equivalent; DataViewer topic labels) [v4m29]
    capitalize: function(s){ if (s == null) return s; s = String(s);
      return s.length ? s.charAt(0).toUpperCase() + s.slice(1) : s; },
    uncapitalize: function(s){ if (s == null) return s; s = String(s);
      return s.length ? s.charAt(0).toLowerCase() + s.slice(1) : s; },
    // Groovy GDK Date.format(pattern) -- java.text.SimpleDateFormat subset [v4m36].
    // grooscript's gs.date() attached a format() to every date IT built; V4 emits a plain
    // `new Date(...)`, so `date.format('dd/MM/yyyy HH:mm')` fell through mc to the throw.
    // Coldwatch Admin breaker: CwNotificationsComponent.formatDate threw 249x and the whole
    // notifications list rendered empty (Dashboard.formatDate too).
    // SimpleDateFormat tokens, NOT moment tokens -- moment objects carry their own .format()
    // and are taken by mc's own-method-first branch long before this fallback is reached.
    dfmt: function(d, p){ if (d == null) return null; if (p == null) return String(d);
      var MON = ['January','February','March','April','May','June','July','August','September','October','November','December'];
      var DAY = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
      function pad(n,w){ var s = String(Math.abs(n)); while (s.length < w) s = '0' + s;
        return (n < 0 ? '-' : '') + s; }
      var y = d.getFullYear(), M = d.getMonth(), da = d.getDate(), H = d.getHours();
      var mi = d.getMinutes(), se = d.getSeconds(), ms = d.getMilliseconds(), dw = d.getDay();
      var h12 = H % 12; if (h12 === 0) h12 = 12;
      var tok = { 'yyyy': pad(y,4), 'yy': pad(y % 100,2), 'y': String(y),
        'MMMM': MON[M], 'MMM': MON[M].slice(0,3), 'MM': pad(M+1,2), 'M': String(M+1),
        'dd': pad(da,2), 'd': String(da), 'EEEE': DAY[dw], 'EEE': DAY[dw].slice(0,3),
        'HH': pad(H,2), 'H': String(H), 'hh': pad(h12,2), 'h': String(h12),
        'mm': pad(mi,2), 'm': String(mi), 'ss': pad(se,2), 's': String(se),
        'SSS': pad(ms,3), 'S': String(ms), 'a': (H < 12 ? 'AM' : 'PM') };
      var out = '', i = 0, s = String(p);
      while (i < s.length) {
        var c = s.charAt(i);
        if (c === "'") {                       // SimpleDateFormat quoted literal ('' = one quote)
          if (s.charAt(i+1) === "'") { out += "'"; i += 2; continue; }
          var e = s.indexOf("'", i+1);
          if (e === -1) { out += s.slice(i+1); break; }
          out += s.slice(i+1, e); i = e + 1; continue;
        }
        if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')) {
          var j = i; while (j < s.length && s.charAt(j) === c) j++;   // longest run of one letter
          var m = s.slice(i, j);
          while (m.length > 0 && tok[m] === undefined) m = m.slice(0, m.length - 1);
          if (m.length > 0) { out += tok[m]; i += m.length; continue; }
          out += s.slice(i, j); i = j; continue;                      // unknown letter: passthrough
        }
        out += c; i++;
      }
      return out; },
    // Groovy `+`: list+list concat / list+elem append / map+map merge / Set union;
    // numbers & strings fall through to JS + (fast path first) [v4m29:
    // `["all"] + topicsSet.sort()` string-coerced under raw JS +].
    plus: function(a,b){
      if (typeof a === 'number') return typeof b === 'number' ? fix(a + b) : (b === undefined ? a + 'null' : (typeof b === 'object' && b !== null ? a + str(b) : a + b));
      if (opOv(a,'plus')) return a.plus(b);
      // Groovy String + collection uses the value's GROOVY toString: "x" + [a:1] is "x[a:1]"
      // and "x" + [1,null] is "x[1, null]" -- NOT "x[object Object]" and "x1,". str() has
      // always rendered both correctly; it simply never saw them, because this line
      // concatenated first and handed str() a finished string. GString interpolation went
      // through str() directly and was right all along, so the two spellings disagreed:
      // "v:${m}" was correct while "v:" + m was not [v4m42]. Found via the Company product,
      // whose auth diagnostics log a map. Numbers/booleans/null keep the raw JS path so
      // "a" + null stays "anull"; Dates and gs maps fall to str's String(x) tail unchanged.
      if (typeof a === 'string') return a + (b === undefined ? 'null' : ((b === null || typeof b !== 'object') ? b : str(b)));
      // Groovy Date + int = plus N DAYS. Raw JS `+` string-concats a Date [v4m37].
      if (a instanceof Date && typeof b === 'number') return new Date(a.getTime() + b * 86400000);
      if (isArr(a)) return a.concat(isArr(b) ? b : (b instanceof Set ? Array.from(b) : [b]));
      if (a instanceof Set) { var s = new Set(a);
        if (isArr(b) || b instanceof Set) { (isArr(b) ? b : Array.from(b)).forEach(function(v){ s.add(v); }); }
        else { s.add(b); }
        return s; }
      // Groovy Map + Map. Do NOT require isPlain on both sides: a socket-borne grooscript map
      // (gs.toGroovy is redefined by the bundle's own @GsNative, so server responses arrive as
      // REAL gs maps even on a V4 page) and Vue's $attrs proxy are object-like but NOT plain,
      // so they fell through to the `a + b` below and STRING-CONCATENATED to the 30-char
      // "[object Object][object Object]". Coldwatch I3MenuButton: btnProps became that string,
      // `<q-btn v-bind="btnProps"/>` spread its char indices AND grooscript's ENUMERABLE
      // String.prototype polyfills onto the <button>; `contains` was the one name already
      // present on the element so Vue set it as a PROPERTY, shadowing native Node.contains ->
      // Quasar's ripple MutationObserver called button.contains(canvas) -> TypeError [v4m39].
      if (a && typeof a === 'object' && b && typeof b === 'object') return Object.assign({}, a, b);
      return a + b; },
    // Groovy `-` [v4m37]: Date-Date = whole DAYS (raw JS gave millis -- silently wrong),
    // Date-int = minus N days, String-String removes the FIRST occurrence, List-List removes
    // elements, Map-Map drops keys. Numbers keep the raw fast path.
    minus: function(a,b){
      if (typeof a === 'number' && typeof b === 'number') return fix(a - b);
      if (opOv(a,'minus')) return a.minus(b);
      if (a instanceof Date) return (b instanceof Date)
        ? Math.round((a.getTime() - b.getTime()) / 86400000)
        : new Date(a.getTime() - b * 86400000);
      if (typeof a === 'string') return (b == null) ? a : a.replace(String(b), '');
      if (isArr(a)) { var rm = isArr(b) ? b : [b];
        return a.filter(function(v){ return !rm.some(function(w){ return eq(v,w); }); }); }
      // Set difference [v4m58]. Without this a Set fell to the map-key branch below and came
      // back a plain object.
      if (typeof Set !== 'undefined' && a instanceof Set) {
        var rm2 = (isArr(b) || b instanceof Set) ? toArr(b) : [b], s2 = new Set();
        a.forEach(function(v){ if (!rm2.some(function(w){ return eq(v,w); })) s2.add(v); }); return s2; }
      // same non-plain-operand reasoning as plus() above [v4m39]
      if (a && typeof a === 'object' && b && typeof b === 'object') { var r = {};
        Object.keys(a).forEach(function(k){ if (!(k in b)) r[k] = a[k]; }); return r; }
      return a - b; },
    // Groovy `*` [v4m37]: String*int and List*int REPEAT (raw JS gave NaN). Numbers fast-path.
    multiply: function(a,b){
      if (typeof a === 'number' && typeof b === 'number') return fix(a * b);
      if (opOv(a,'multiply')) return a.multiply(b);
      if (typeof a === 'string' && typeof b === 'number') { var s = '';
        for (var i = 0; i < b; i++) s += a; return s; }
      if (isArr(a) && typeof b === 'number') { var r = [];
        for (var i = 0; i < b; i++) r = r.concat(a); return r; }
      return a * b; },
    // Groovy Date.parse(pattern, text) -- SimpleDateFormat subset, mirrors dfmt's tokens.
    // JS Date.parse IGNORES a 2nd arg and returns millis, so the static form was silently
    // wrong before routing here [v4m37].
    dparse: function(p, s){ if (p == null || s == null) return null;
      var y = 1970, M = 0, d = 1, H = 0, mi = 0, se = 0;
      var i = 0, j = 0, ps = String(p), ss = String(s);
      function num(w){ var st = j, k = 0;
        while (j < ss.length && k < w && ss.charAt(j) >= '0' && ss.charAt(j) <= '9') { j++; k++; }
        var v = parseInt(ss.slice(st, j), 10); return isNaN(v) ? 0 : v; }
      while (i < ps.length) {
        var c = ps.charAt(i);
        if (c === "'") {                                  // quoted literal, e.g. yyyy-MM-dd'T'HH:mm
          if (ps.charAt(i+1) === "'") { j++; i += 2; continue; }
          var e = ps.indexOf("'", i+1);
          var lit = (e === -1) ? ps.slice(i+1) : ps.slice(i+1, e);
          j += lit.length; i = (e === -1) ? ps.length : e + 1; continue;
        }
        if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')) {
          var k2 = i; while (k2 < ps.length && ps.charAt(k2) === c) k2++;
          var w = k2 - i;
          if (c === 'y') { y = num(w > 2 ? 4 : 2); if (w <= 2) y += (y < 70 ? 2000 : 1900); }
          else if (c === 'M') { M = num(w) - 1; }
          else if (c === 'd') { d = num(w); }
          else if (c === 'H' || c === 'h') { H = num(w); }
          else if (c === 'm') { mi = num(w); }
          else if (c === 's') { se = num(w); }
          else if (c === 'S') { num(w); }
          else { j += w; }                                // unsupported field: skip same width
          i = k2; continue;
        }
        i++; j++;                                          // literal separator
      }
      return new Date(y, M, d, H, mi, se); },
    // GDK methods Groovy puts on JS BUILT-INS. grooscript shipped these by returning AUGMENTED
    // objects (gs.date() carried format()); V4 returns the bare built-in, so they live here and
    // are reached from mc AFTER own-method/static/methodMissing -- a receiver with its own
    // next()/format()/step() still wins. Returns undefined when it does not handle (n,o) [v4m37].
    bgdk: function(o, n, a){
      var x = (a && a.length > 0) ? a[0] : undefined;
      var y = (a && a.length > 1) ? a[1] : undefined;
      var z = (a && a.length > 2) ? a[2] : undefined;
      if (n === 'length' && typeof o === 'string' && !(a && a.length)) return o.length;   // reached by list*.length()
      // Cross-type GDK [v4m40]: Groovy puts compareTo/isEmpty on String/Number/Date/List/Map,
      // but the JS built-ins have neither. Reached only AFTER own-method dispatch, so a
      // receiver carrying its own compareTo still wins. Found by sweeping REAL product code
      // for GDK names the runtime does not implement, not by guessing: UnitEventsTab sorts
      // with a.startedAt.compareTo(b.startedAt), CordovaBrowser guards on opts.isEmpty().
      if (n === 'compareTo' && a && a.length === 1) {
        var ca = (o instanceof Date) ? o.getTime() : o, cb = (x instanceof Date) ? x.getTime() : x;
        if (ca == null || cb == null) return (ca == null && cb == null) ? 0 : (ca == null ? -1 : 1);
        return ca < cb ? -1 : (ca > cb ? 1 : 0); }
      // Groovy Object.with{ } -- works on every receiver, so it sits above the type
      // branches. Very common idiom; it simply calls the closure with the receiver [v4m43].
      if ((n === 'with' || n === 'tap') && typeof x === 'function') {
        var pd = x.delegate, prs = x.resolveStrategy, wr; x.delegate = o; x.resolveStrategy = 1;
        try { wr = x(o); } finally { x.delegate = pd; x.resolveStrategy = prs; }
        return n === 'tap' ? o : wr; }
      if (n === 'hashCode' && (!a || !a.length)) return D.hash(o);
      if (n === 'inspect' && (!a || !a.length)) return typeof o === 'string' ? "'" + o + "'" : (isArr(o) ? '[' + o.map(function(v){ return D.bgdk(v, 'inspect', []); }).join(', ') + ']' : str(o));
      if (n === 'asType' && a && a.length === 1) return x === String ? str(o) : (x === J.Integer || x === J.Long ? D.asInt(o) : (x === J.Double || x === J.BigDecimal ? D.asNum(o) : (typeof x === 'function' ? D.asType(o, x) : o)));
      if (n === 'getAt' && a && a.length === 1) return D.getAt(o, x);
      if (n === 'putAt' && a && a.length === 2) { o[x] = y; return null; }
      if (n === 'printStackTrace' && o instanceof Error) { if (console.error) console.error(o.stack || String(o)); return null; }
      if (n === 'iterator' && (isArr(o) || typeof o === 'string' || o instanceof Set)) { var ia = toArr(o), ii = 0;
        return { hasNext: function(){ return ii < ia.length; }, next: function(){ return ia[ii++]; } }; }
      if (o instanceof RegExp) {
        if (n === 'matcher') return D.matcher(x, o);
        if (n === 'pattern') return o.source;
        if (n === 'split') return String(x).split(o);
        if (n === 'isCase') return D.isCase(o, x);
        return undefined; }
      if (n === 'is') return o === x;                       // Groovy identity test [v4m45]
      if (typeof o === 'function' && n === 'curry') {       // Closure.curry [v4m45]
        var pre = a.slice();
        return function(){ return o.apply(null, pre.concat(Array.prototype.slice.call(arguments))); }; }
      // Groovy Object.equals(x) is VALUE equality, and JS objects/strings have no equals()
      // at all, so own-method dispatch never intercepts it. Villas-and-Hotels' AngularService
      // bootstrap does `metaClass.methods.find { it.name.equals('init') }` on every service
      // init, so this threw on their core startup path [v4m47].
      if (n === 'equals' && a && a.length === 1) return D.eq(o, x);
      if (n === 'isEmpty' && (!a || a.length === 0)) {
        if (typeof o === 'string' || Array.isArray(o)) return o.length === 0;
        if (o instanceof Map || o instanceof Set) return o.size === 0;
        if (o && typeof o === 'object') return Object.keys(o).length === 0; }
      if (o instanceof Date) {
        if (n === 'format') return D.dfmt(o, x);
        if (n === 'clearTime') { o.setHours(0,0,0,0); return o; }   // Groovy MUTATES and returns it
        if (n === 'next') return new Date(o.getTime() + 86400000);
        if (n === 'previous') return new Date(o.getTime() - 86400000);
        if (n === 'plus') return D.plus(o, x);
        if (n === 'minus') return D.minus(o, x);
        if (n === 'getDateString') return D.dfmt(o, 'dd/MM/yyyy');
        if (n === 'getTimeString') return D.dfmt(o, 'HH:mm:ss');
        if (n === 'before') return o.getTime() < (x instanceof Date ? x.getTime() : x);
        if (n === 'after') return o.getTime() > (x instanceof Date ? x.getTime() : x);
        if (n === 'toTimestamp' || n === 'getTime') return o.getTime();
        return undefined;
      }
      if (typeof o === 'number') {
        if (n === 'abs') return Math.abs(o);
        if (n === 'intdiv') return Math.trunc(o / x);
        // Groovy Number.round() / round(decimals) [v4m41]. No call site in the Coldwatch or
        // Company corpora (every .round( there is the JS static Math.round, which already
        // works) -- added because it is part of the Groovy contract V4 claims to implement.
        if (n === 'round') { if (x == null) return Math.round(o); var rf = Math.pow(10, x); return Math.round(o * rf) / rf; }
        if (n === 'power') return Math.pow(o, x);
        if (n === 'mod' || n === 'remainder') return fix(o % x);
        if (n === 'plus') return fix(o + x); if (n === 'minus') return fix(o - x);
        if (n === 'multiply') return fix(o * x); if (n === 'div') return fix(o / x);
        if (n === 'negative' || n === 'negate' || n === 'unaryMinus') return -o;
        if (n === 'intValue' || n === 'longValue' || n === 'toLong' || n === 'shortValue' || n === 'byteValue' || n === 'toBigInteger') return Math.trunc(o);
        if (n === 'doubleValue' || n === 'floatValue' || n === 'toBigDecimal' || n === 'toFloat') return o;
        if (n === 'trunc') { if (x == null) return Math.trunc(o); var tf = Math.pow(10, x); return Math.trunc(o * tf) / tf; }
        if (n === 'floor') return Math.floor(o); if (n === 'ceil') return Math.ceil(o);
        if (n === 'max') return Math.max(o, x); if (n === 'min') return Math.min(o, x);
        if (n === 'isNaN') return o !== o; if (n === 'signum') return o > 0 ? 1 : (o < 0 ? -1 : 0);
        if (n === 'next') return o + 1; if (n === 'previous') return o - 1;
        if (n === 'and') return o & x; if (n === 'or') return o | x; if (n === 'xor') return o ^ x;
        if (n === 'leftShift') return o << x; if (n === 'rightShift') return o >> x;
        if (n === 'upto') { for (var i = o; i <= x; i++) y(i); return o; }
        if (n === 'downto') { for (var i = o; i >= x; i--) y(i); return o; }
        if (n === 'step') { if (y > 0) { for (var i = o; i < x; i += y) z(i); }
          else if (y < 0) { for (var i = o; i > x; i += y) z(i); } return o; }
        return undefined;
      }
      if (typeof o === 'string') {
        if (n === 'center') { var w = x, p = (y == null) ? ' ' : String(y);
          var t = w - o.length; if (t <= 0) return o;
          var lf = Math.floor(t / 2), rt = t - lf, L = '', R = '';
          while (L.length < lf) L += p; while (R.length < rt) R += p;
          return L.slice(0, lf) + o + R.slice(0, rt); }
        if (n === 'readLines') { var b = o.replace(/(\r\n|\r|\n)$/, '');
          return b === '' ? [] : b.split(/\r\n|\r|\n/); }
        if (n === 'multiply') return D.multiply(o, x);
        if (n === 'minus') return D.minus(o, x);
        // [v4m43] Groovy String GDK missing from JS strings.
        if (n === 'isInteger') return /^[+-]?[0-9]+$/.test(o.trim());
        if (n === 'equalsIgnoreCase') return typeof x === 'string' && o.toLowerCase() === x.toLowerCase();
        if (n === 'replaceFirst') return o.replace(x instanceof RegExp ? x : new RegExp(x), y);
        if (n === 'toList') return o.split('');
        if (n === 'matches') { var mr = x instanceof RegExp ? x : new RegExp(x);
          var mm = o.match(new RegExp('^(?:' + mr.source + ')$')); return mm !== null; }
        if (n === 'eachLine') { o.split(/\r\n|\r|\n/).forEach(function(ln, li){
          x.length >= 2 ? x(ln, li) : x(ln); }); return o; }
        if (n === 'toLong' || n === 'toShort' || n === 'toBigInteger') return pint(o);
        if (n === 'toBigDecimal') return pnum(o);
        if (n === 'isLong' || n === 'isBigInteger') return /^[+-]?[0-9]+$/.test(o.trim());
        if (n === 'isDouble' || n === 'isFloat' || n === 'isBigDecimal') return o.trim() !== '' && !isNaN(Number(o));
        if (n === 'isBlank' || n === 'isAllWhitespace') return o.trim() === '';
        if (n === 'strip') return o.trim();
        if (n === 'stripLeading') return o.replace(/^\s+/, ''); if (n === 'stripTrailing') return o.replace(/\s+$/, '');
        if (n === 'repeat') return D.multiply(o, x);
        if (n === 'plus') return D.plus(o, x); if (n === 'leftShift') return o + str(x);
        if (n === 'next') return o.slice(0, -1) + String.fromCharCode(o.charCodeAt(o.length - 1) + 1);
        if (n === 'previous') return o.slice(0, -1) + String.fromCharCode(o.charCodeAt(o.length - 1) - 1);
        if (n === 'compareToIgnoreCase') return cmp(o.toLowerCase(), String(x).toLowerCase());
        if (n === 'toCharArray' || n === 'getChars' || n === 'chars') return o.split('');
        if (n === 'getBytes' || n === 'bytes') { var bs = [], be = unescape(encodeURIComponent(o)); for (var bi = 0; bi < be.length; bi++) bs.push(be.charCodeAt(bi)); return bs; }
        if (n === 'toSet') return new Set(o.split(''));
        if (n === 'takeWhile') { var twi = 0; while (twi < o.length && truthy(x(o.charAt(twi)))) twi++; return o.slice(0, twi); }
        if (n === 'dropWhile') { var dwi = 0; while (dwi < o.length && truthy(x(o.charAt(dwi)))) dwi++; return o.slice(dwi); }
        if (n === 'stripIndent') { var sl = o.split('\n'), mn = -1;
          sl.forEach(function(l){ if (l.trim() === '') return; var w = l.length - l.replace(/^[ \t]+/, '').length; if (mn < 0 || w < mn) mn = w; });
          return mn <= 0 ? o : sl.map(function(l){ return l.trim() === '' ? l.replace(/^[ \t]+/, '') : l.slice(mn); }).join('\n'); }
        if (n === 'stripMargin') { var mc0 = x == null ? '|' : String(x);
          return o.split('\n').map(function(l){ var t = l.replace(/^[ \t]+/, ''); return t.charAt(0) === mc0 ? t.slice(1) : l; }).join('\n'); }
        if (n === 'expand') { var ts = x == null ? 8 : x;
          return o.split('\n').map(function(l){ var r = ''; for (var k = 0; k < l.length; k++) { var ch = l.charAt(k);
            if (ch === '\t') { do { r += ' '; } while (r.length % ts !== 0); } else r += ch; } return r; }).join('\n'); }
        if (n === 'normalize') return o.replace(/\r\n|\r/g, '\n');
        if (n === 'tr') { var from = String(x), to = String(y); return o.split('').map(function(ch){ var k = from.indexOf(ch);
          return k === -1 ? ch : to.charAt(Math.min(k, to.length - 1)); }).join(''); }
        if (n === 'eachMatch') { var em = x instanceof RegExp ? new RegExp(x.source, 'g') : new RegExp(x, 'g'), mt;
          while ((mt = em.exec(o)) !== null) { mt.length > 1 && y.length !== 1 ? y.apply(null, slice(mt)) : y(mt.length > 1 ? slice(mt) : mt[0]); if (mt[0] === '') em.lastIndex++; }
          return o; }
        if (n === 'findAll' && y) { var fa = [], fg = x instanceof RegExp ? new RegExp(x.source, 'g') : new RegExp(x, 'g'), fm;
          while ((fm = fg.exec(o)) !== null) { fa.push(fm.length > 1 && y.length !== 1 ? y.apply(null, slice(fm)) : y(fm.length > 1 ? slice(fm) : fm[0])); if (fm[0] === '') fg.lastIndex++; }
          return fa; }
        return undefined;
      }
      if (Array.isArray(o)) {
        // Groovy List.removeAt(i) MUTATES the list and returns the removed element [v4m40];
        // JS Array has no such method. Real call site: AdminUnitDetailsComponent tag removal.
        if (n === 'removeAt') { var rmv = o.splice(x, 1); return rmv.length ? rmv[0] : null; }
        // ---- Collection GDK the JS Array simply does not have [v4m43]. Every one of these
        // threw "No method X on Array" at runtime on code that transpiled clean. NOTE
        // push/pop deliberately KEEP JS semantics -- see the guide; Groovy's push prepends
        // and pop removes the FIRST element, and flipping them would silently reverse list
        // order at the 58 existing push call sites in the Coldwatch bundle alone.
        if (n === 'head') return o.length ? o[0] : null;
        if (n === 'tail') return o.slice(1);
        if (n === 'init') return o.slice(0, o.length - 1);
        if (n === 'toList') return o.slice();
        if (n === 'subList') return o.slice(x, y);
        if (n === 'step') return o.filter(function(v,i){ return i % x === 0; });
        if (n === 'takeWhile') { var tw = []; for (var ti = 0; ti < o.length; ti++) {
          if (!D.truthy(x(o[ti]))) break; tw.push(o[ti]); } return tw; }
        if (n === 'dropWhile') { var di = 0; while (di < o.length && D.truthy(x(o[di]))) di++; return o.slice(di); }
        if (n === 'intersect') { var it0 = toArr(x); return o.filter(function(v){
          return it0.some(function(w){ return D.eq(v,w); }); }); }
        if (n === 'disjoint') { var dj = toArr(x); return !o.some(function(v){
          return dj.some(function(w){ return D.eq(v,w); }); }); }
        if (n === 'swap') { var tv = o[x]; o[x] = o[y]; o[y] = tv; return o; }   // in place, as Groovy does
        if (n === 'collate') { var cl = [], cstep = (y == null || typeof y === 'boolean') ? x : y, keep = !(y === false || z === false);
          for (var ci2 = 0; ci2 < o.length; ci2 += cstep) { var chunk = o.slice(ci2, ci2 + x); if (chunk.length === x || keep) cl.push(chunk); } return cl; }
        if (n === 'removeLast') return o.length ? o.pop() : null;
        if (n === 'removeFirst') return o.length ? o.shift() : null;
        if (n === 'getFirst') return o.length ? o[0] : null; if (n === 'getLast') return o.length ? o[o.length - 1] : null;
        if (n === 'get') return D.getAt(o, x);
        if (n === 'set') { var ov = o[x]; o[x] = y; return ov === undefined ? null : ov; }
        if (n === 'toSet') return new Set(o);
        if (n === 'asList' || n === 'asImmutable' || n === 'asUnmodifiable' || n === 'asSynchronized' || n === 'toArray') return o;
        if (n === 'toSorted') return D.sort(o.slice(), x);
        if (n === 'toUnique') return D.unique(o.slice(), x);
        if (n === 'plus') return D.plus(o, x); if (n === 'minus') return D.minus(o, x); if (n === 'multiply') return D.multiply(o, x);
        if (n === 'average') return o.length ? fix(o.reduce(function(p, q){ return p + q; }, 0) / o.length) : 0;
        if (n === 'shuffled') { var sh = o.slice(); for (var si2 = sh.length - 1; si2 > 0; si2--) { var sj = Math.floor(Math.random() * (si2 + 1)), st2 = sh[si2]; sh[si2] = sh[sj]; sh[sj] = st2; } return sh; }
        if (n === 'findResults') { var fr = []; o.forEach(function(v, i){ var r = call1(x, v, i); if (r !== null && r !== undefined) fr.push(r); }); return fr; }
        if (n === 'collectNested') return o.map(function rec(v){ return isArr(v) ? v.map(rec) : x(v); });
        if (n === 'permutations') { var pr = []; (function pm(rest, acc){ if (!rest.length) { pr.push(acc); return; }
          rest.forEach(function(v, i){ pm(rest.slice(0, i).concat(rest.slice(i + 1)), acc.concat([v])); }); })(o, []); return pr; }
        if (n === 'subsequences') { var ss = []; for (var m2 = 1; m2 < (1 << o.length); m2++) ss.push(o.filter(function(v, i){ return m2 & (1 << i); })); return ss; }
        if (n === 'combinations') return o.reduce(function(acc, v){ var vs = isArr(v) ? v : [v], out = [];
          acc.forEach(function(p){ vs.forEach(function(w){ out.push(p.concat([w])); }); }); return out; }, [[]]);
        if (n === 'eachWithIndex') { o.forEach(function(v, i){ x(v, i); }); return o; }
        if (n === 'withDefault' || n === 'withLazyDefault' || n === 'withEagerDefault') return o;
        if (n === 'reverseEach') { for (var ri = o.length - 1; ri >= 0; ri--) x(o[ri]); return o; }
        if (n === 'transpose') { var tr = [], cols = o.length ? o[0].length : 0;
          for (var ci = 0; ci < cols; ci++) tr.push(o.map(function(row){ return row[ci]; })); return tr; }
        if (n === 'findIndexOf') { for (var fi = 0; fi < o.length; fi++) if (D.truthy(x(o[fi]))) return fi; return -1; }
        if (n === 'findLastIndexOf') { for (var li = o.length - 1; li >= 0; li--) if (D.truthy(x(o[li]))) return li; return -1; }
        if (n === 'findResult') { for (var qi = 0; qi < o.length; qi++) {
          var qr = x(o[qi]); if (qr !== null && qr !== undefined && qr !== false) return qr; } return null; }
        if (n === 'grep') { if (typeof x === 'function') return o.filter(function(v){ return D.truthy(x(v)); });
          if (x instanceof RegExp) return o.filter(function(v){ return x.test(D.str(v)); });
          return o.filter(function(v){ return D.eq(v, x); }); }
        if (n === 'split' && typeof x === 'function') { var yes = [], no = [];
          o.forEach(function(v){ (D.truthy(x(v)) ? yes : no).push(v); }); return [yes, no]; }
        if (n === 'countBy') { var cb = {}; o.forEach(function(v){ var k = D.str(x(v));
          cb[k] = (cb[k] || 0) + 1; }); return cb; }
        if (n === 'collectEntries') { var ce = {};
          o.forEach(function(v, i){ var pr = x ? call1(x, v, i) : v;
            if (Array.isArray(pr)) ce[pr[0]] = pr[1];
            else if (pr && typeof pr === 'object') Object.keys(pr).forEach(function(k){ ce[k] = pr[k]; }); });
          return ce; }
        if (n === 'containsAll') return (x || []).every(function(w){
          return o.some(function(v){ return D.eq(v, w); }); });
        if (n === 'withIndex') return o.map(function(v,i){ return [v, i]; });
        if (n === 'indexed') { var ix = {}; o.forEach(function(v,i){ ix[i] = v; }); return ix; }
        return undefined;
      }
      // ---- Map GDK. A plain object has none of these as own methods, so dispatch reaches
      // here safely; a gs map or any receiver carrying its own get/put still wins [v4m43].
      if (isPlain(o)) {
        if (n === 'get') { var gv = o[x]; if (gv === undefined && y !== undefined) { o[x] = y; return y; }   // get(key, default) also stores it
          if (gv === undefined && o.$dflt) { gv = o[x] = o.$dflt(x); } return gv === undefined ? null : gv; }
        if (n === 'put') { var pv = o[x]; o[x] = y; return pv === undefined ? null : pv; }
        if (n === 'containsValue') return Object.keys(o).some(function(k){ return D.eq(o[k], x); });
        if (n === 'getOrDefault') return hasOwn.call(o, x) ? o[x] : y;
        if (n === 'withDefault') { Object.defineProperty(o, '$dflt', { value: x, configurable: true }); return o; }
        if (n === 'putIfAbsent') { if (o[x] == null) { o[x] = y; return null; } return o[x]; }
        if (n === 'computeIfAbsent') { if (o[x] == null) o[x] = y(x); return o[x]; }
        if (n === 'plus') return D.plus(o, x); if (n === 'minus') return D.minus(o, x);
        if (n === 'collectValues') { var cv = {}; Object.keys(o).forEach(function(k){ cv[k] = x(o[k]); }); return cv; }
        if (n === 'collectKeys') { var ck = {}; Object.keys(o).forEach(function(k){ ck[x(k)] = o[k]; }); return ck; }
        if (n === 'findResult') { var ks = Object.keys(o); for (var fi2 = 0; fi2 < ks.length; fi2++) {
          var frr = x.length >= 2 ? x(ks[fi2], o[ks[fi2]]) : x({ key: ks[fi2], value: o[ks[fi2]] }); if (frr !== null && frr !== undefined) return frr; } return y === undefined ? null : y; }
        if (n === 'findResults') { var frs = []; Object.keys(o).forEach(function(k){
          var r = x.length >= 2 ? x(k, o[k]) : x({ key: k, value: o[k] }); if (r !== null && r !== undefined) frs.push(r); }); return frs; }
        if (n === 'asImmutable' || n === 'asUnmodifiable' || n === 'asSynchronized') return o;
        if (n === 'entrySet') return Object.keys(o).map(function(k){ return { key: k, value: o[k] }; });
        if (n === 'subMap') { var sm = {}; (x || []).forEach(function(k){
          if (Object.prototype.hasOwnProperty.call(o, k)) sm[k] = o[k]; }); return sm; }
        if (n === 'countBy') { var mb = {}; Object.keys(o).forEach(function(k){
          var kk = D.str(x.length >= 2 ? x(k, o[k]) : x({ key: k, value: o[k] }));
          mb[kk] = (mb[kk] || 0) + 1; }); return mb; }
        if (n === 'collectEntries') { var me = {}; Object.keys(o).forEach(function(k){
          var pr = x.length >= 2 ? x(k, o[k]) : x({ key: k, value: o[k] });
          if (Array.isArray(pr)) me[pr[0]] = pr[1];
          else if (pr && typeof pr === 'object') Object.keys(pr).forEach(function(k2){ me[k2] = pr[k2]; }); });
          return me; }
        return undefined;
      }
      return undefined; },
    // gs.fs parity -- resolve a bare name unknown at compile time inside an instance
    // method: dynamic this (Vue proxy data: `if (allowRegistration)`) -> owner instance
    // -> lexical/global probe (never a raw ReferenceError; Groovy yields null-ish).
    fs: function(n, dyn, own, lex, c){ var v, cs, i, d, o;
      if (c) { cs = chainOf(c);
        if (n === 'delegate') return cs[0].delegate === undefined ? null : cs[0].delegate;
        for (i = 0; i < cs.length; i++) { d = cs[i].delegate; if (d != null && cs[i].resolveStrategy === 1 && dgHas(d, n)) return gp(d, n); } }
      try { if (dyn != null && dyn !== globalThis) { v = dyn[n]; if (v !== undefined) return v; } } catch (e1) {}
      try { if (own != null && own !== dyn) { v = own[n]; if (v !== undefined) return v; } } catch (e2) {}
      // an inner or anonymous class reaches the instance that created it
      try { for (o = own && own.$outer; o; o = o.$outer) { v = o[n]; if (v !== undefined) return v; } } catch (e4) {}
      if (c) for (i = 0; i < cs.length; i++) { d = cs[i].delegate; if (d != null && dgHas(d, n)) return gp(d, n); }
      try { v = lex(); } catch (e3) { v = undefined; }
      return v === undefined ? null : v; },
    // A write goes through setProperty, then a setter (o.x = v IS o.setX(v)), then
    // propertyMissing(name, value) when the object has no such property; else it is stored.
    pset: function(o,p,v){ if (o == null) return v;
      if (typeof o === 'object' && !isArr(o) && !isPlain(o)) {
        if (typeof o.setProperty === 'function') { o.setProperty(p, v); return v; }
        if (typeof p === 'string' && p.length > 0) {
          var sf = o['set' + p.charAt(0).toUpperCase() + p.slice(1)];
          if (typeof sf === 'function') { sf.call(o, v); return v; }
          var pm = o.propertyMissing;
          if (typeof pm === 'function' && (pm.$max || pm.length) >= 2 && !(p in o)) { pm.call(o, p, v); return v; } } }
      o[p] = v; return v; },
    mc: function(o,n,a){ if (o == null) return null;
      // Groovy Date.parse(pattern, text). `Date` is NOT a ClassExpression at CONVERSION phase,
      // so this arrives as D$.mc(Date,'parse',[...]) -- and JS Date.parse IS a real function,
      // so own-method-first below would take it and silently ignore the 2nd arg (-> NaN).
      // Must be intercepted BEFORE that branch [v4m37].
      if (o === Date && n === 'parse' && a && a.length >= 2) return D.dparse(a[0], a[1]);
      if (o === String && a && a.length) {
        if (n === 'format') return D.fmt(a[0], a.slice(1));
        if (n === 'valueOf') return str(a[0]);
        if (n === 'join') return toArr(a.length === 2 && typeof a[1] === 'object' ? a[1] : a.slice(1)).map(str).join(a[0]); }
      // Same trap as Date.parse: these EXIST on JS strings, so own-method-first would take
      // them, but Groovy means something different. String.replace(a,b) replaces EVERY
      // occurrence (JS replaces only the first -- 'aXbXc'.replace('X','-') was silently
      // 'a-bXc'), and String.split(re,limit) keeps the remainder in the last field the way
      // Java does (JS truncates -- 'a:b:c'.split(':',2) was ['a','b'], losing ':c') [v4m43].
      // Groovy closure.call(args) vs JS Function.prototype.call(thisArg, args): own-method
      // dispatch would hand arg 0 to `this` and leave the parameter undefined, so
      // f.call(4) on { x -> x*2 } quietly returned NaN instead of 8 [v4m45].
      // Two INCOMPATIBLE idioms share this spelling. Groovy closure.call(x) passes x as an
      // ARGUMENT; JS Function.prototype.call(x) passes x as `this`, which is what the Vue
      // dynamic-this hook pattern relies on (hook.call(proxy), see dyn_this_hook). Arity
      // decides: a closure that declares no parameters cannot be meaning "pass an argument",
      // so a lone object argument binds `this`; anything else passes arguments, which fixes
      // { x -> x*2 }.call(4) quietly returning NaN [v4m45/46].
      if (typeof o === 'function' && (n === 'call' || n === 'doCall')) {
        if (o.length === 0 && a && a.length === 1 && a[0] !== null && typeof a[0] === 'object')
          return o.apply(a[0], []);
        return o.apply(null, a || []); }
      if (typeof o === 'string' && a) {
        if (n === 'replace' && a.length === 2 && typeof a[0] === 'string') return o.split(a[0]).join(a[1]);
        // split(sep, limit) keeps the remainder in the LAST field the way Java does; plain
        // JS truncates and loses it ('a:b:c'.split(':',2) was ['a','b'], dropping ':c').
        // The separator stays LITERAL, deliberately: real Groovy treats it as a regex, but
        // the shipped corpora call .split('.'), .split('|') and .split('?') expecting literal
        // delimiters, and regex semantics would return garbage for all of them. Pass a real
        // pattern (~/.../) when you want regex splitting [v4m43/45].
        // Groovy's split takes a REGEX and drops trailing empty fields. A string separator is
        // read as a regex only when it is written like one -- an escape, a character class, a
        // group, a quantified character or an alternation. Anything else ('.', '|', '. ') is
        // literal: as a regex it would split on every character, which no caller means.
        if (n === 'split' && a.length >= 1 && (typeof a[0] === 'string' || a[0] instanceof RegExp)) {
          var sep = a[0], lim = a.length === 2 && typeof a[1] === 'number' ? a[1] : 0;
          var lit = typeof sep === 'string' && !/\\|\[|\(|[^|+*.?^$][+*?]|[^|]\|[^|]/.test(sep);
          var rx = lit ? null : (sep instanceof RegExp ? sep : new RegExp(sep));
          var parts = (sep === '') ? o.split('') : (lit ? o.split(sep) : o.split(rx));
          if (lim > 0 && parts.length > lim) {
            if (lit) { var keep = parts.slice(0, lim - 1); keep.push(parts.slice(lim - 1).join(sep)); return keep; }
            var out = [], rest = o, mm, gx = new RegExp(rx.source, rx.flags.replace('g', ''));
            while (out.length < lim - 1 && (mm = gx.exec(rest)) !== null && mm[0] !== '') { out.push(rest.slice(0, mm.index)); rest = rest.slice(mm.index + mm[0].length); }
            out.push(rest); return out; }
          if (lim === 0) while (parts.length > 1 && parts[parts.length - 1] === '') parts.pop();
          return parts; }
      }
      if (typeof o === 'function') { var cr = D.cgdk(o, n, a || []); if (cr !== undefined) return cr.v; }
      var f = o[n]; if (typeof f === 'function') return f.apply(o, a);
      // a record's accessor x() is its component x
      if ((!a || !a.length) && typeof o === 'object' && o.constructor && o.constructor.$gsRec && o.constructor.$gsRec.indexOf(n) !== -1) return o[n];
      if (typeof o === 'object' && !isArr(o) && !isPlain(o) && o.constructor && !FN_BUILTINS[n] && typeof o.constructor[n] === 'function') {
        return o.constructor[n].apply(o.constructor, a);   // instance -> static (Groovy semantics)
      }
      if (typeof o.methodMissing === 'function') { var r = o.methodMissing(n, a);
        return (r === undefined || r === null) ? o : r; }  // gs parity: proxies chain
      if (typeof o.getProperty === 'function') { var g = o.getProperty(n); if (typeof g === 'function') return g.apply(o, a); }
      if (n === 'clone' && (!a || a.length === 0)) return D.clone(o);  // dynamic-dispatch GDK clone
      var bg = D.bgdk(o, n, a); if (bg !== undefined) return bg;   // GDK on JS built-ins [v4m36/37]
      if (GDKN[n] && typeof D[n] === 'function') return D[n].apply(null, [o].concat(a || []));
      // Groovy bean accessors [v4m52]: every property also answers getFoo()/isFoo(), and
      // setFoo(v) writes it. Groovy synthesises those; V4 emits a plain field, so
      // `withBoolean.isData()` threw on code that transpiled clean. gp() already does the
      // reverse (o.foo -> o.getFoo()). Last resort: a real method of that name won above.
      if (!a || a.length === 0) {
        if (n.length > 3 && n.slice(0,3) === 'get') { var gpn = n.charAt(3).toLowerCase() + n.slice(4);
          if (o[gpn] !== undefined) return o[gpn]; }
        if (n.length > 2 && n.slice(0,2) === 'is') { var ipn = n.charAt(2).toLowerCase() + n.slice(3);
          if (o[ipn] !== undefined) return o[ipn]; }
      }
      if (a && a.length === 1 && n.length > 3 && n.slice(0,3) === 'set') {
        var spn = n.charAt(3).toLowerCase() + n.slice(4);
        if (o[spn] !== undefined) { o[spn] = a[0]; return null; }   // guarded: Groovy needs the property to exist
      }
      // A JS Set reaches the collection GDK as an array [v4m52]: `new HashSet().toList()`
      // threw. Mutators (add/delete) are native and were taken above, so only reads land here.
      if (typeof Set !== 'undefined' && o instanceof Set) { var sr = D.mc(Array.from(o), n, a);
        return (isArr(sr) && (n === 'intersect' || n === 'grep' || n === 'plus' || n === 'minus')) ? new Set(sr) : sr; }
      // an Iterable answers the collection GDK through its iterator
      if (typeof o === 'object' && typeof o.iterator === 'function' && n !== 'iterator') return D.mc(D.iter(o), n, a);
      // an inner class reaches the methods of the instance that created it
      if (typeof o === 'object' && o.$outer != null) return D.mc(o.$outer, n, a);
      // a closure standing in for a single-method interface: any other name calls it
      if (typeof o === 'function' && !isClass(o)) return o.apply(null, a || []);
      throw new TypeError('No method ' + n + ' on ' + (o && o.constructor ? o.constructor.name : typeof o)); },
    // Closure methods. Returns {v: result}, or undefined when the name is not one of them.
    cgdk: function(o, n, a){
      if (n === 'curry') return { v: function(){ return o.apply(this, a.concat(slice(arguments))); } };
      if (n === 'rcurry') return { v: function(){ return o.apply(this, slice(arguments).concat(a)); } };
      if (n === 'ncurry') return { v: function(){ var x = slice(arguments); return o.apply(this, x.slice(0, a[0]).concat(a.slice(1), x.slice(a[0]))); } };
      if (n === 'memoize') { var memo = {}; return { v: function(){ var k = JSON.stringify(slice(arguments));
        if (!hasOwn.call(memo, k)) memo[k] = o.apply(this, arguments); return memo[k]; } }; }
      // trampoline(args) hands back the next step instead of taking it; trampoline() is the loop that runs them
      if (n === 'trampoline') { if (a.length) { var real = o.$tr || o; return { v: { $step: function(){ return real.apply(null, a); } } }; }
        var loop = function(){ var r = o.apply(this, arguments); while (r != null && typeof r.$step === 'function') r = r.$step(); return r; };
        loop.$tr = o; return { v: loop }; }
      if (n === 'rightShift' || n === 'andThen') return { v: D.rightShift(o, a[0]) };
      if (n === 'leftShift' || n === 'compose') return { v: D.leftShift(o, a[0]) };
      if (n === 'getMaximumNumberOfParameters') return { v: o.$max !== undefined ? o.$max : o.length };
      if (n === 'setDelegate') { o.delegate = a[0]; return { v: null }; }
      if (n === 'getDelegate') return { v: o.delegate === undefined ? null : o.delegate };
      if (n === 'setResolveStrategy') { o.resolveStrategy = a[0]; return { v: null }; }
      if (n === 'isCase') return { v: truthy(o(a[0])) };
      // JS Function.prototype.apply(thisArg, argsArray) keeps its meaning; a single plain
      // argument is a single-method interface being called (Function.apply(x)).
      if (n === 'apply' && !isClass(o) && a.length === 1 && a[0] != null) return { v: o(a[0]) };
      return undefined; },
    // Groovy subscript [v4m43]: NEGATIVE indices count from the end ('hello'[-1] is 'o',
    // [1,2,3][-1] is 3) and an index LIST gathers ([1,2,3,4][[0,2]] is [1, 3]). Raw JS
    // c[-1] is undefined, so both were silently wrong rather than loud.
    // `as List` coercion: a string explodes to characters, a Set/array copies [v4m43].
    // String.format / sprintf subset: %s %d %f %x %% with - 0 width and .precision.
    // Covers the conversions that actually appear in app code; anything else is left as
    // written rather than guessed at [v4m45].
    fmt: function(f, args){ var i = 0;
      return String(f).replace(/%(-)?(0)?([0-9]+)?(?:\.([0-9]+))?([sdfxn%])/g,
        function(m, left, zero, width, prec, conv){
          if (conv === '%') return '%';
          if (conv === 'n') return '\n';
          var v = args[i++], t;
          if (conv === 'd') t = String(Math.round(Number(v)));
          else if (conv === 'f') t = Number(v).toFixed(prec == null ? 6 : Number(prec));
          else if (conv === 'x') t = Number(v).toString(16);
          else t = str(v);
          var w = width ? Number(width) : 0, neg = t.charAt(0) === '-';
          if (zero && !left && neg) { t = t.slice(1); while (t.length < w - 1) t = '0' + t; return '-' + t; }
          while (t.length < w) t = left ? t + ' ' : (zero ? '0' + t : ' ' + t);
          return t; }); },
    asList: function(c){ if (c == null) return [];
      if (typeof c === 'string') return c.split('');
      if (isArr(c)) return c.slice();
      if (c instanceof Set) return Array.from(c);
      if (isPlain(c)) return entries(c);
      return [c]; },
    next: function(v){ return typeof v === 'number' ? v + 1 : D.mc(v, 'next', []); },
    prev: function(v){ return typeof v === 'number' ? v - 1 : D.mc(v, 'previous', []); },
    // o[k] = v: a negative index counts from the end of a list, and a class may define putAt.
    putAt: function(o,k,v){ if (o == null) throw new TypeError('Cannot set ' + k + ' on null');
      if (isArr(o)) { if (typeof k === 'number' && k < 0) k += o.length; o[k] = v; return v; }
      if (opOv(o,'putAt')) { o.putAt(k, v); return v; }
      o[k] = v; return v; },
    getAt: function(c,i){ if (c == null) return null;
      if (opOv(c,'getAt')) return c.getAt(i);
      if (isArr(i) && (isArr(c) || typeof c === 'string')) return i.map(function(j){ return D.getAt(c, j); });
      if (typeof i === 'number') {
        if (typeof c === 'string') { var si = i < 0 ? c.length + i : i; return c.charAt(si); }
        if (isArr(c)) { var ai = i < 0 ? c.length + i : i; var av = c[ai]; return av === undefined ? null : av; }
      }
      var v = c[i]; if (v === undefined && c.$dflt && isPlain(c)) { v = c[i] = c.$dflt(i); }
      return v === undefined ? null : v; },
    getAtRange: function(c,a,b,incl){ if (c == null) return null;
      var isStr = typeof c === 'string'; var arr = isStr ? c.split('') : c; var n = arr.length;
      var A = a < 0 ? n + a : a; var B = b < 0 ? n + b : b;
      var idx = D.range ? D.range(A, B, incl) : []; var out = [];
      for (var i = 0; i < idx.length; i++) out.push(arr[idx[i]]);
      return isStr ? out.join('') : out; },
    statics: function(C, names){ names.forEach(function(F){
      if (!(F in C.prototype)) Object.defineProperty(C.prototype, F, {
        get: function(){ return C[F]; }, set: function(v){ C[F] = v; }, configurable: true }); }); },
    bindAll: function(o){
      // grooscript methods are per-instance closures (self-bound); ES6 prototype methods
      // lose `this` when extracted (vue.init, register()'s methodsMap, Vue lifecycle hooks).
      // Bind every prototype method onto the instance at construction for gs parity.
      // The list is worked out once per class, at its first instance; emitted classes keep
      // their methods in $gsBind, so for them it is empty.
      var proto = Object.getPrototypeOf(o), list = BOUND.get(proto);
      if (!list) { list = []; var got = {};
        for (var p = proto; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
          Object.getOwnPropertyNames(p).forEach(function(n){
            if (n === 'constructor' || n.indexOf('$gs') === 0 || got[n] === 1) return;
            var d = Object.getOwnPropertyDescriptor(p, n);
            if (d && typeof d.value === 'function') { got[n] = 1; list.push(n, d.value); }
          });
        }
        BOUND.set(proto, list); }
      for (var i = 0; i < list.length; i += 2) {
        if (!Object.prototype.hasOwnProperty.call(o, list[i])) o[list[i]] = list[i + 1].bind(o); }
      return o; },
    // ('a'..'c') is a CHARACTER range in Groovy; comparing/incrementing the strings
    // directly yielded just ['a'] [v4m45].
    // The result is an array tagged as a range ($rg: from, to, open-left, open-right), which
    // is what lets it print as 1..4 and answer .from / .to.
    range: function(a,b,incl,exl){ var r = [], k;
      if (typeof a === 'string' && typeof b === 'string' && a.length === 1 && b.length === 1) {
        var ca = a.charCodeAt(0), cb = b.charCodeAt(0);
        if (ca <= cb) { for (k = ca; incl ? k <= cb : k < cb; k++) r.push(String.fromCharCode(k)); }
        else { for (k = ca; incl ? k >= cb : k > cb; k--) r.push(String.fromCharCode(k)); }
      } else if (a <= b) { for (k = a; incl ? k <= b : k < b; k++) r.push(k); }
      else { for (k = a; incl ? k >= b : k > b; k--) r.push(k); }
      if (exl && r.length) r.shift();
      Object.defineProperty(r, '$rg', { value: [a, b, !!exl, !incl] });
      return r; },
    iter: function(c){ if (c == null) return []; if (isArr(c)) return c;
      if (typeof c === 'string') return c.split('');
      if (isPlain(c)) return entries(c);
      // Iterable: iterator() answering hasNext()/next() the Java way, or next() the JavaScript way.
      if (typeof c.iterator === 'function') { var it = c.iterator(), r0 = [], st;
        if (isArr(it)) return it;
        if (typeof it.hasNext === 'function') { while (truthy(it.hasNext())) r0.push(it.next()); return r0; }
        while (!(st = it.next()).done) r0.push(st.value); return r0; }
      if (c.constructor && c.constructor.$gsRec) return c.toList();
      if (typeof c.forEach === 'function') { var r = []; c.forEach(function(v){ r.push(v); }); return r; }
      return [c]; },
    div: function(a,b){ if (typeof a === 'number') return fix(a / b);
      if (opOv(a,'div')) return a.div(b); return a / b; },
    // Groovy 5 spells the overload of % `remainder`; `mod` is the older name.
    mod: function(a,b){ if (typeof a === 'number') return fix(a % b);
      if (opOv(a,'remainder')) return a.remainder(b);
      if (opOv(a,'mod')) return a.mod(b); return a % b; },
    // closure >> closure and closure << closure compose.
    rightShift: function(a,b){ if (typeof a === 'number') return a >> b;
      if (typeof a === 'function' && typeof b === 'function') return function(){ return b(a.apply(this, arguments)); };
      if (opOv(a,'rightShift')) return a.rightShift(b); return a >> b; },
    power: function(a,b){ if (typeof a === 'number') return Math.pow(a, b);
      if (opOv(a,'power')) return a.power(b); return Math.pow(a, b); },
    neg: function(a){ if (typeof a === 'number') return -a; if (opOv(a,'negative')) return a.negative();
      if (isArr(a)) return a.map(D.neg); return -a; },
    pos: function(a){ if (opOv(a,'positive')) return a.positive(); return +a; },
    bneg: function(a){ if (typeof a === 'number') return ~a; if (typeof a === 'string') return new RegExp(a);
      if (opOv(a,'bitwiseNegate')) return a.bitwiseNegate(); return ~a; },
    // & | ^ : bits on numbers, logic on booleans, intersection / union / difference on sets.
    band: function(a,b){ if (typeof a === 'number') return a & b; if (typeof a === 'boolean') return a && truthy(b);
      if (opOv(a,'and')) return a.and(b);
      if (a instanceof Set || isArr(a)) { var o = toArr(b), r = toArr(a).filter(function(v){ return o.some(function(w){ return eq(v,w); }); });
        return a instanceof Set ? new Set(r) : r; }
      return a & b; },
    bor: function(a,b){ if (typeof a === 'number') return a | b; if (typeof a === 'boolean') return a || truthy(b);
      if (opOv(a,'or')) return a.or(b);
      if (a instanceof Set || isArr(a)) { var r = toArr(a).slice(); toArr(b).forEach(function(v){ if (!r.some(function(w){ return eq(v,w); })) r.push(v); });
        return a instanceof Set ? new Set(r) : r; }
      return a | b; },
    bxor: function(a,b){ if (typeof a === 'number') return a ^ b; if (typeof a === 'boolean') return a !== truthy(b);
      if (opOv(a,'xor')) return a.xor(b);
      if (a instanceof Set || isArr(a)) { var x = toArr(a), y = toArr(b);
        var r = x.filter(function(v){ return !y.some(function(w){ return eq(v,w); }); })
          .concat(y.filter(function(v){ return !x.some(function(w){ return eq(v,w); }); }));
        return a instanceof Set ? new Set(r) : r; }
      return a ^ b; },
    // Ordering. Two numbers compare directly; everything else goes through cmp, which knows
    // compareTo and puts null first.
    lt: function(a,b){ return (typeof a === 'number' && typeof b === 'number') ? a < b : cmp(a,b) < 0; },
    gt: function(a,b){ return (typeof a === 'number' && typeof b === 'number') ? a > b : cmp(a,b) > 0; },
    le: function(a,b){ return (typeof a === 'number' && typeof b === 'number') ? a <= b : cmp(a,b) <= 0; },
    ge: function(a,b){ return (typeof a === 'number' && typeof b === 'number') ? a >= b : cmp(a,b) >= 0; },
    // Groovy isCase: what a switch label, `in` and grep all ask.
    isCase: function(c, v){ if (c == null) return v == null;
      if (c instanceof RegExp) return v != null && new RegExp('^(?:' + c.source + ')$', c.flags.replace('g', '')).test(str(v));
      if (typeof c === 'function') return isClass(c) ? v instanceof c : truthy(c(v));
      if (isArr(c)) return c.some(function(w){ return eq(w, v); });
      if (c instanceof Set) return c.has(v);
      if (typeof c === 'object' && !isPlain(c) && typeof c.isCase === 'function') return truthy(c.isCase(v));
      if (isPlain(c)) return truthy(c[v]);
      return eq(c, v); },
    exc: exc, J: J, $v: 2,
    fail: function(line, m){ return new (exc('AssertionError'))((m === undefined ? '' : str(m) + '. ') + 'Assertion failed at line ' + line); },
    // Conversions: `x as T`, `(T) x`, and the value a typed declaration stores.
    asInt: function(x, cast){ if (x == null) return null; if (typeof x === 'number') return Math.trunc(x);
      if (typeof x === 'boolean') return x ? 1 : 0;
      if (typeof x === 'string') return (cast && x.length === 1) ? x.charCodeAt(0) : pint(x);
      if (opOv(x,'asType')) return x.asType(J.Integer);
      return x; },
    asNum: function(x){ if (x == null) return null; if (typeof x === 'number') return x;
      if (typeof x === 'string') return pnum(x); if (opOv(x,'asType')) return x.asType(J.Double); return x; },
    asStr: function(x){ if (x == null) return null; if (opOv(x,'asType')) return x.asType(String); return str(x); },
    asChar: function(x){ if (typeof x === 'number') return String.fromCharCode(x); if (typeof x === 'string') return x.charAt(0); return x; },
    asType: function(x, C){ if (x == null) return null; if (x instanceof C) return x;
      if (opOv(x,'asType')) return x.asType(C);
      if (typeof x === 'string' && C.$gsEnum) return C.valueOf(x);
      if (isPlain(x)) return Object.assign(new C(), x);
      return x; },
    arr: function(sizes, zero){ function mk(d){ var a = [], i; for (i = 0; i < sizes[d]; i++) a.push(d + 1 < sizes.length ? mk(d + 1) : zero); return a; }
      return mk(0); },
    // `::` -- Type::new, Type::staticMethod, Type::instanceMethod (unbound) or instance::method.
    mref: function(t, n){
      if (n === 'new') return function(){ return new (Function.prototype.bind.apply(t, [null].concat(slice(arguments))))(); };
      if (typeof t === 'function' && t.prototype) {
        if (hasStatic(t, n)) return function(){ return t[n].apply(t, arguments); };
        return function(recv){ return D.mc(recv, n, slice(arguments, 1)); }; }
      return function(){ return D.mc(t, n, slice(arguments)); }; },
    // print / printf write no newline. The text waits here and leads the next line the
    // console prints; a newline inside it prints at once.
    print: function(s){ pbuf += s;
      if (!phook && typeof console !== 'undefined') { phook = true; var orig = console.log;
        console.log = function(){ if (!pbuf) return orig.apply(console, arguments);
          var b = pbuf, a = slice(arguments); pbuf = '';
          if (a.length) a[0] = b + a[0]; else a.push(b); return orig.apply(console, a); }; }
      if (pbuf.indexOf('\n') !== -1) { var parts = pbuf.split('\n'), i; pbuf = '';
        for (i = 0; i < parts.length - 1; i++) console.log(parts[i]);
        pbuf = parts[parts.length - 1]; } },
    // A bare name inside a closure that nothing in scope declares: the closure's delegate may
    // own it. Owner first, as Groovy defaults; delegate first where the closure asks (with, tap).
    dg: function(c, n, lex){ var cs = chainOf(c), i, d;
      if (n === 'delegate') return cs[0].delegate === undefined ? null : cs[0].delegate;
      for (i = 0; i < cs.length; i++) { d = cs[i].delegate; if (d != null && cs[i].resolveStrategy === 1 && dgHas(d, n)) return gp(d, n); }
      var v, err = null; try { v = lex(); } catch (e) { err = e; }
      if (err === null && v !== undefined) return v;
      for (i = 0; i < cs.length; i++) { d = cs[i].delegate; if (d != null && dgHas(d, n)) return gp(d, n); }
      if (err) throw err; return null; },
    dgset: function(c, n, v, lex){ var cs = chainOf(c), i, d;
      for (i = 0; i < cs.length; i++) { d = cs[i].delegate;
        if (d != null && cs[i].resolveStrategy === 1 && (isPlain(d) || dgHas(d, n))) { D.pset(d, n, v); return v; } }
      try { lex(v); return v; }
      catch (e) { for (i = 0; i < cs.length; i++) { d = cs[i].delegate; if (d != null && dgHas(d, n)) { D.pset(d, n, v); return v; } } throw e; } },
    dgc: function(c, n, a, fn, dyn){ var cs = chainOf(c), i, d;
      for (i = 0; i < cs.length; i++) { d = cs[i].delegate; if (d != null && cs[i].resolveStrategy === 1 && dgCan(d, n)) return D.mc(d, n, a); }
      if (fn) return fn.apply(undefined, a);
      if (dyn != null && typeof dyn[n] === 'function') return dyn[n].apply(dyn, a);
      for (i = 0; i < cs.length; i++) { d = cs[i].delegate; if (d != null && dgCan(d, n)) return D.mc(d, n, a); }
      if (dyn != null) return D.mc(dyn, n, a);
      throw new ReferenceError(n + ' is not defined'); },
    // Methods that share a name. Each entry is [fewest args, most (-1 = any), a type per
    // parameter, the function]; a type is a name D.isa knows or a thunk to a class. The call
    // goes to the first entry whose count and types fit, tried from the most typed down.
    ovl: function(sigs, fb){
      function typed(s){ var n = 0; s[2].forEach(function(t){ if (t != null) n++; }); return n; }
      var order = sigs.map(function(s, i){ return [s, i]; }).sort(function(p, q){ return (typed(q[0]) - typed(p[0])) || (p[1] - q[1]); })
        .map(function(p){ return p[0]; }), max = 0;
      function fits(s, a, mode){ var n = a.length; if (n < s[0] || (s[1] !== -1 && n > s[1])) return false;
        if (mode === 2) return true;
        if (mode === 0 && s[1] !== n) return false;
        for (var i = 0; i < n && i < s[2].length; i++) { var t = s[2][i], x = a[i]; if (t == null || x == null) continue;
          if (typeof t === 'string' ? !D.isa(x, t) : !(x instanceof t())) return false; }
        return true; }
      var f = function(){ var a = arguments, m, i;
        for (m = 0; m < 3; m++) for (i = 0; i < order.length; i++) if (fits(order[i], a, m)) return order[i][3].apply(this, a);
        if (typeof fb === 'function') return fb.apply(this, a);
        return order[0][3].apply(this, a); };
      sigs.forEach(function(s){ max = Math.max(max, s[1] === -1 ? s[2].length : s[1]); }); f.$max = max;
      return f; },
    // A non-static inner class or an anonymous class is handed the instance creating it.
    // `import static T.*`: the function a bare name stands for.
    simp: function(n, fn, types){ if (fn) return fn;
      for (var i = 0; i < types.length; i++) if (types[i] != null && typeof types[i][n] === 'function') return types[i][n].bind(types[i]);
      throw new ReferenceError(n + ' is not defined'); },
    inner: function(outer, mk){ var prev = D.$o; D.$o = outer; try { return mk(); } finally { D.$o = prev; } },
    takeOuter: function(){ var o = D.$o; D.$o = null; return o === undefined ? null : o; },
    // A record: value equality, the canonical toString, and its components as a list or a map.
    // An accessor x() cannot be a second property named x, so D.mc answers it from the field.
    record: function(C, comps){ C.$gsRec = comps; var P = C.prototype;
      function def(n, f){ if (!hasOwn.call(P, n)) Object.defineProperty(P, n, { value: f, writable: true, configurable: true }); }
      def('toString', function(){ var o = this; return C.name + '[' + comps.map(function(k){ return k + '=' + str(o[k]); }).join(', ') + ']'; });
      def('equals', function(x){ var o = this; return x instanceof C && comps.every(function(k){ return eq(o[k], x[k]); }); });
      def('hashCode', function(){ return D.hash(this.toString()); });
      def('toList', function(){ var o = this; return comps.map(function(k){ return o[k]; }); });
      def('toMap', function(){ var o = this, m = {}; comps.forEach(function(k){ m[k] = o[k]; }); return m; });
      def('getAt', function(i){ return this[comps[i]]; });
      def('size', function(){ return comps.length; });
      return C; },
    hash: function(x){ var s = str(x), h = 0, i; for (i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0; return h; },
    // `text =~ pattern`: every match, as Groovy's Matcher indexes them -- matcher[0] is the
    // whole match when the pattern has no groups, else [whole, group1, ...]. Empty when nothing matched.
    matcher: function(s, re){ var out = [], src = (re instanceof RegExp) ? re.source : String(re);
      var fl = (re instanceof RegExp) ? re.flags.replace('g', '') : '', g = new RegExp(src, fl + 'g'), m, t = str(s);
      if (s != null) while ((m = g.exec(t)) !== null) { out.push(m.length > 1 ? slice(m) : m[0]); if (m[0] === '') g.lastIndex++; }
      var whole = s != null && new RegExp('^(?:' + src + ')$', fl).exec(t);
      function hid(n, v){ Object.defineProperty(out, n, { value: v }); }
      hid('$m', true); hid('matches', function(){ return !!whole; }); hid('find', function(){ return out.length > 0; });
      hid('group', function(i){ var f = whole || (out.length ? [].concat(out[0]) : null); return f ? (f[i || 0] === undefined ? null : f[i || 0]) : null; });
      hid('groupCount', function(){ return new RegExp(src + '|').exec('').length - 1; });
      hid('hasGroup', function(){ return new RegExp(src + '|').exec('').length > 1; });
      hid('getCount', function(){ return out.length; });
      return out; },
    leftShift: function(l,r){ if (typeof l === 'number') return l << r;
      if (typeof l === 'function' && typeof r === 'function') return function(){ return l(r.apply(this, arguments)); };
      if (opOv(l,'leftShift')) return l.leftShift(r);
      if (isArr(l)) { l.push(r); return l; }
      if (l instanceof Set) { l.add(r); return l; }
      if (typeof l === 'string') return l + r; if (l && typeof l === 'object') { Object.assign(l,r); return l; } return l; },
    isIn: function(x,c){ if (c == null) return false; if (isArr(c)) return c.some(function(v){ return eq(v,x); });
      if (c instanceof RegExp || typeof c === 'function' || (typeof c === 'object' && !isPlain(c) && typeof c.isCase === 'function')) return D.isCase(c, x);
      if (typeof c === 'string') return c.indexOf(x) !== -1; if (isPlain(c)) return Object.prototype.hasOwnProperty.call(c,x);
      if (typeof c.contains === 'function') return c.contains(x); if (typeof c.has === 'function') return c.has(x); return false; },
    // Trait/interface registry [v4m53]. Traits are copied into their implementors, so there is
    // no JS class to test with instanceof; the implementor records every name it satisfies.
    // Set as an own property of the constructor -- ES6 statics inherit down the class chain,
    // and a subclass that registers its own list has already had the parent's folded in.
    iface: function(C, names){ C.__ifaces = names; return C; },
    // Groovy enum [v4m57]. Constants are objects on the class carrying name()/ordinal()/
    // toString(), plus values()/valueOf() on the class itself. Object.create(C.prototype)
    // keeps `Days.monday instanceof Days` true; $gsBind is invoked by hand because that
    // path bypasses the constructor that would normally install the instance closures.
    enumOf: function(C, names, args, bodies){
      var vals = []; C.$gsEnum = true;
      names.forEach(function(n, i){
        var B = (bodies && bodies[n]) || C;
        var e = Object.create(B.prototype);
        if (typeof e.$gsBind === 'function') { try { e.$gsBind(); } catch (ignore) {} }
        e.name = function(){ return n; };
        e.ordinal = function(){ return i; };
        if (!hasOwn.call(e, 'toString')) e.toString = function(){ return n; };
        if (!hasOwn.call(e, 'compareTo')) e.compareTo = function(o){ return i - o.ordinal(); };
        e.next = function(){ return vals[(i + 1) % vals.length]; };
        e.previous = function(){ return vals[(i + vals.length - 1) % vals.length]; };
        C[n] = e; vals.push(e);
        // The constructor runs for every constant: it is also what sets the field initialisers.
        if (typeof e.$gsInit === 'function') e.$gsInit.apply(e, (args && args[i]) || []);
      });
      C.values = function(){ return vals.slice(); };
      C.valueOf = function(n){ var v = C[n];
        if (v === undefined || vals.indexOf(v) === -1) throw new (exc('IllegalArgumentException'))('No enum constant ' + C.name + '.' + n); return v; };
      return C; },
    isa: function(x,t,ctor){ switch(t){
      case 'String': case 'GString': case 'CharSequence': return typeof x === 'string';
      // One JS number type stands for all of Java's: a whole number is an Integer, any number a Double.
      case 'Integer': case 'Long': case 'Short': case 'Byte': case 'BigInteger': return typeof x === 'number' && Math.floor(x) === x;
      case 'Float': case 'Double': case 'Number': case 'BigDecimal': return typeof x === 'number';
      case 'Boolean': return typeof x === 'boolean';
      case 'Character': return typeof x === 'string' && x.length === 1;
      case 'Object': return x != null;
      case 'Range': return isArr(x) && !!x.$rg;
      case 'Pattern': return x instanceof RegExp;
      case 'List': case 'ArrayList': case 'LinkedList': return isArr(x);
      // A Set IS a Collection in Groovy, and `as Set` now yields a real JS Set [v4m58].
      case 'Collection': case 'Iterable': return isArr(x) || (typeof Set !== 'undefined' && x instanceof Set);
      case 'Set': case 'HashSet': case 'LinkedHashSet': case 'TreeSet':
        return typeof Set !== 'undefined' && x instanceof Set;
      case 'Map': case 'HashMap': case 'LinkedHashMap': case 'TreeMap': return isPlain(x);
      case 'Closure': case 'Function': return typeof x === 'function';
      case 'Date': return x instanceof Date;
      default:
        if (ctor && (x instanceof ctor)) return true;
        if (x != null && x.constructor && x.constructor.__ifaces &&
            x.constructor.__ifaces.indexOf(t) !== -1) return true;
        if (t === 'Throwable' || EXP[t] || /Exception$/.test(t)) return excIsa(x, t);
        if (t === 'Enum') return x != null && x.constructor && x.constructor.$gsEnum === true;
        return false; } },
    size: function(x){ if (x == null) return null; if (own(x,'size')) return ownCall(x,'size',arguments);
      if (typeof x === 'string' || isArr(x)) return x.length;
      if (x instanceof Set || x instanceof Map) return x.size;
      if (typeof x === 'object') return Object.keys(x).length; return 0; },
    each: function(c,f){ if (c == null) return c; if (own(c,'each')) return ownCall(c,'each',arguments);
      if (isArr(c) || typeof c === 'string') { toArr(c).forEach(function(v,i){ call1(f,v,i); }); return c; }
      if (isPlain(c)) { entries(c).forEach(function(e,i){ callE(f,e,i); }); return c; }
      if (typeof c.forEach === 'function') { c.forEach(f); return c; }
      toArr(c).forEach(function(v,i){ call1(f,v,i); }); return c; },
    eachWithIndex: function(c,f){ if (c == null) return c;
      if (isArr(c) || typeof c === 'string') { toArr(c).forEach(function(v,i){ f(v,i); }); return c; }
      if (isPlain(c)) { entries(c).forEach(function(e,i){ f.length >= 3 ? f(e.key,e.value,i) : f(e,i); }); return c; }
      if (own(c,'eachWithIndex')) return ownCall(c,'eachWithIndex',arguments); return c; },
    collect: function(c,f){ if (c == null) return []; if (own(c,'collect')) return ownCall(c,'collect',arguments);
      if (isPlain(c)) return entries(c).map(function(e,i){ return callE(f,e,i); });
      if (!f) return toArr(c).slice();
      return toArr(c).map(function(v,i){ return call1(f,v,i); }); },
    findAll: function(c,f){ if (c == null) return c;
      if (typeof c === 'string' && (f instanceof RegExp || typeof f === 'string')) {
        var g = f instanceof RegExp ? new RegExp(f.source, f.flags.indexOf('g') === -1 ? f.flags + 'g' : f.flags)
                                    : new RegExp(f, 'g');
        return c.match(g) || []; }
      if (own(c,'findAll')) return ownCall(c,'findAll',arguments);
      var p = f ? function(v, i){ return truthy(call1(f, v, i)); } : truthy;
      if (isPlain(c)) { var r = {}; entries(c).forEach(function(e){ if (f ? truthy(callE(f,e)) : truthy(e.value)) r[e.key] = e.value; }); return r; }
      return toArr(c).filter(function(v, i){ return p(v, i); }); },
    // 'a1b2'.find(/[0-9]/) is regex matching, not collection search -- a RegExp is not
    // callable so the collection path threw 'not a function' [v4m43].
    find: function(c,f){ if (c == null) return null;
      if (!f && isArr(c) && c.$m) return c.length > 0;  // matcher.find()
      if (typeof c === 'string' && (f instanceof RegExp || typeof f === 'string')) {
        var fm = c.match(f instanceof RegExp ? f : new RegExp(f)); return fm ? fm[0] : null; }
      if (own(c,'find')) return ownCall(c,'find',arguments);
      if (isPlain(c)) { var es = entries(c); for (var i = 0; i < es.length; i++)
        if (f ? truthy(callE(f, es[i])) : truthy(es[i].value)) return es[i]; return null; }
      var a = toArr(c); for (var j = 0; j < a.length; j++) if (f ? truthy(call1(f, a[j], j)) : truthy(a[j])) return a[j]; return null; },
    any: function(c,f){ if (c == null) return false; if (own(c,'any')) return ownCall(c,'any',arguments);
      if (isPlain(c)) return entries(c).some(function(e){ return truthy(f ? callE(f,e) : e.value); });
      return toArr(c).some(function(v, i){ return truthy(f ? call1(f, v, i) : v); }); },
    every: function(c,f){ if (c == null) return true; if (own(c,'every')) return ownCall(c,'every',arguments);
      if (isPlain(c)) return entries(c).every(function(e){ return truthy(f ? callE(f,e) : e.value); });
      return toArr(c).every(function(v, i){ return truthy(f ? call1(f, v, i) : v); }); },
    // Groovy: [].sum() is null (NOT 0), and sum(initial) seeds the total -- the second
    // argument is only a closure when it IS one, [1,2].sum(10) is 13 [v4m43].
    sum: function(c,f){ if (c == null) return null; if (own(c,'sum')) return ownCall(c,'sum',arguments);
      var seed, fn = null;
      if (typeof f === 'function') fn = f; else if (f !== undefined) seed = f;
      var a = toArr(c).map(function(v){ return fn ? fn(v) : v; });
      if (!a.length) return seed !== undefined ? seed : null;
      var t = a.reduce(function(x,y){ return D.plus(x, y); });
      return seed !== undefined ? D.plus(seed, t) : t; },
    // Groovy inject has BOTH arities: inject(seed){a,b->} and inject{a,b->} (first element
    // seeds it). The one-arg form arrived as init=closure, f=undefined -> 'not a function' [v4m43].
    inject: function(c,init,f){ if (c == null) return init;
      if (f === undefined && typeof init === 'function') {
        var a0 = toArr(c); if (!a0.length) return null;
        return a0.slice(1).reduce(function(acc,v){ return init(acc,v); }, a0[0]); }
      if (isPlain(c) && f.length >= 3) return entries(c).reduce(function(acc,e){ return f(acc, e.key, e.value); }, init);
      return toArr(c).reduce(function(acc,v){ return f(acc,v); }, init); },
    join: function(c,sep){ if (c == null) return ''; if (own(c,'join')) return ownCall(c,'join',arguments);
      return toArr(c).map(str).join(sep == null ? '' : sep); },
    contains: function(c,x){ if (c == null) return false; if (own(c,'contains')) return ownCall(c,'contains',arguments);
      if (typeof c === 'string') return c.indexOf(x) !== -1;
      if (isArr(c)) return c.some(function(v){ return eq(v,x); });
      if (isPlain(c)) return Object.keys(c).some(function(k){ return eq(c[k],x); });
      if (typeof c.has === 'function') return c.has(x); return false; },
    containsKey: function(m,k){ if (m == null) return false; if (own(m,'containsKey')) return ownCall(m,'containsKey',arguments);
      if (m instanceof Map) return m.has(k); return Object.prototype.hasOwnProperty.call(m,k); },
    keySet: function(m){ if (m == null) return []; if (own(m,'keySet')) return ownCall(m,'keySet',arguments); return Object.keys(m); },
    values: function(m){ if (m == null) return []; if (own(m,'values')) return ownCall(m,'values',arguments);
      if (isArr(m)) return m; return Object.keys(m).map(function(k){ return m[k]; }); },
    // Sorting a MAP yields a MAP in key order (or closure order), not a list of entries [v4m43].
    sort: function(c,f,g){ if (c == null) return c; if (own(c,'sort')) return ownCall(c,'sort',arguments);
      // sort(false) { } and sort(false, comparator): the flag says "leave the receiver alone"
      if (typeof f === 'boolean' && typeof g === 'function' && isArr(c)) { var cp = f ? c : c.slice();
        if (g.length >= 2) cp.sort(g); else cp.sort(function(x,y){ return cmp(g(x), g(y)); }); return cp; }
      // Groovy List.sort() sorts IN PLACE and returns the SAME list; only sort(false)
      // returns a copy. Returning a copy meant `l.sort(); use(l)` silently used the
      // UNSORTED list -- a wrong answer, not an error [v4m45].
      if (isArr(c)) {
        var mutate = (f !== false), fn2 = (typeof f === 'function') ? f : null;
        var target = mutate ? c : c.slice();
        if (!fn2) target.sort(cmp);
        else if (fn2.length >= 2) target.sort(fn2);
        else target.sort(function(x,y){ return cmp(fn2(x), fn2(y)); });
        return target; }
      if (isPlain(c)) { var es = entries(c).slice();
        if (!f) es.sort(function(p,q){ return cmp(p.key, q.key); });
        else if (f.length >= 2) es.sort(f);
        else es.sort(function(p,q){ return cmp(f(p), f(q)); });
        var so = {}; es.forEach(function(e){ so[e.key] = e.value; }); return so; }
      var a = toArr(c).slice(); if (!f) return a.sort(cmp);
      if (f.length >= 2) return a.sort(f);
      return a.sort(function(x,y){ return cmp(f(x), f(y)); }); },
    // Groovy List.unique() also mutates in place and returns the same list [v4m45].
    unique: function(c,f,g){ if (c == null) return c; var a = toArr(c), r = [], keep = true;
      if (typeof f === 'boolean') { keep = f; f = g; }   // unique(false) returns a copy
      if (f && f.length >= 2) a.forEach(function(v){ if (!r.some(function(w){ return f(w, v) === 0; })) r.push(v); });
      else { // keys that are all numbers or all strings are equal exactly when a Set says so;
        // from the first other key on, every key is compared with eq
        var ks = [], seen = new Set(), kt = null, bySet = true;
        a.forEach(function(v){ var kv = f ? f(v) : v, t = typeof kv;
          if (bySet && (t === 'string' || (t === 'number' && kv === kv)) && (kt === null || kt === t)) { kt = t;
            if (seen.has(kv)) return; seen.add(kv); }
          else { bySet = false; if (ks.some(function(w){ return eq(w, kv); })) return; }
          ks.push(kv); r.push(v); }); }
      if (isArr(c) && keep) { c.length = 0; r.forEach(function(v){ c.push(v); }); return c; }
      return r; },
    first: function(c){ if (c == null) return null; if (own(c,'first')) return ownCall(c,'first',arguments); return toArr(c)[0]; },
    last: function(c){ if (c == null) return null; if (own(c,'last')) return ownCall(c,'last',arguments);
      var a = toArr(c); return a[a.length - 1]; },
    reverse: function(c){ if (c == null) return c; if (typeof c === 'string') return c.split('').reverse().join('');
      if (own(c,'reverse')) return ownCall(c,'reverse',arguments); return toArr(c).slice().reverse(); },
    flatten: function(c){ if (c == null) return []; if (own(c,'flatten')) return ownCall(c,'flatten',arguments);
      var out = []; (function rec(a){ a.forEach(function(v){ isArr(v) ? rec(v) : out.push(v); }); })(toArr(c)); return out; },
    collectMany: function(c,f){ if (c == null) return []; var out = [];
      toArr(c).forEach(function(v){ var r = f(v); (isArr(r) ? r : [r]).forEach(function(w){ out.push(w); }); }); return out; },
    min: function(c,f){ if (c == null) return null; if (own(c,'min')) return ownCall(c,'min',arguments);
      var a = toArr(c); if (!a.length) return null; return a.reduce(function(x,y){
        return cmp(f ? f(x) : x, f ? f(y) : y) <= 0 ? x : y; }); },
    max: function(c,f){ if (c == null) return null; if (own(c,'max')) return ownCall(c,'max',arguments);
      var a = toArr(c); if (!a.length) return null; return a.reduce(function(x,y){
        return cmp(f ? f(x) : x, f ? f(y) : y) >= 0 ? x : y; }); },
    count: function(c,x){ if (c == null) return 0; if (own(c,'count')) return ownCall(c,'count',arguments);
      if (typeof c === 'string' && typeof x === 'string') return x.length ? c.split(x).length - 1 : 0;
      if (isPlain(c) && typeof x === 'function') return entries(c).filter(function(e){ return truthy(callE(x, e)); }).length;
      var a = toArr(c); if (typeof x === 'function') return a.filter(function(v, i){ return truthy(call1(x, v, i)); }).length;
      return a.filter(function(v){ return eq(v,x); }).length; },
    // indexOf by VALUE: [a, b].indexOf(equalToB) finds b, where the native search wants the same object.
    indexOf: function(c,x,from){ if (c == null) return -1; if (own(c,'indexOf')) return ownCall(c,'indexOf',arguments);
      if (isArr(c)) { for (var i = from || 0; i < c.length; i++) if (eq(c[i], x)) return i; return -1; }
      return typeof c.indexOf === 'function' ? c.indexOf(x, from) : -1; },
    lastIndexOf: function(c,x){ if (c == null) return -1; if (own(c,'lastIndexOf')) return ownCall(c,'lastIndexOf',arguments);
      if (isArr(c)) { for (var i = c.length - 1; i >= 0; i--) if (eq(c[i], x)) return i; return -1; }
      return typeof c.lastIndexOf === 'function' ? c.lastIndexOf(x) : -1; },
    // groupBy over a MAP groups its ENTRIES and yields sub-MAPS, not a list of entry
    // objects; the closure takes (k,v). Previously the map case fell through the list path
    // and produced a single NaN key [v4m43].
    groupBy: function(c,f){ var r = {}; if (c == null) return r;
      if (isPlain(c)) { entries(c).forEach(function(e){ var k = str(callE(f,e));
        (r[k] = r[k] || {})[e.key] = e.value; }); return r; }
      toArr(c).forEach(function(v){ var k = str(f(v)); (r[k] = r[k] || []).push(v); }); return r; },
    take: function(c,n){ if (c == null) return c; if (typeof c === 'string') return c.substring(0, n);
      if (own(c,'take')) return ownCall(c,'take',arguments); return toArr(c).slice(0, n); },
    drop: function(c,n){ if (c == null) return c; if (typeof c === 'string') return c.substring(n);
      if (own(c,'drop')) return ownCall(c,'drop',arguments); return toArr(c).slice(n); },
    remove: function(c,x){ if (c == null) return null; if (own(c,'remove')) return ownCall(c,'remove',arguments);
      if (isArr(c)) { if (typeof x === 'number') return c.splice(x,1)[0];
        var i = c.findIndex(function(v){ return eq(v,x); }); if (i >= 0) { c.splice(i,1); return true; } return false; }
      if (typeof Set !== 'undefined' && c instanceof Set) return c.delete(x);   // Set has delete, not remove [v4m58]
      if (isPlain(c)) { var old = c[x]; delete c[x]; return old; } return null; },
    add: function(c,x,y){ if (c == null) return false; if (own(c,'add')) return ownCall(c,'add',arguments);
      if (isArr(c)) { if (arguments.length >= 3) c.splice(x, 0, y); else c.push(x); return true; } return false; },
    addAll: function(c,xs){ if (c == null || xs == null) return false; if (own(c,'addAll')) return ownCall(c,'addAll',arguments);
      if (isArr(c)) { toArr(xs).forEach(function(v){ c.push(v); }); return true; } return false; },
    putAll: function(m,m2){ if (m == null || m2 == null) return m; if (own(m,'putAll')) return ownCall(m,'putAll',arguments);
      Object.assign(m, m2); return m; },
    removeAll: function(c,xs){ if (c == null) return false; if (own(c,'removeAll')) return ownCall(c,'removeAll',arguments);
      if (isArr(c)) { if (typeof xs === 'function') { for (var i = c.length - 1; i >= 0; i--) { if (truthy(xs(c[i]))) c.splice(i,1); } return true; }
        toArr(xs).forEach(function(x){ var j = c.findIndex(function(v){ return eq(v,x); }); if (j >= 0) c.splice(j,1); }); return true; } return false; },
    clear: function(c){ if (c == null) return c; if (own(c,'clear')) return ownCall(c,'clear',arguments);
      if (isArr(c)) { c.length = 0; return c; } if (isPlain(c)) { Object.keys(c).forEach(function(k){ delete c[k]; }); } return c; },
    replaceAll: function(s,re,rep){ if (s == null) return s; if (own(s,'replaceAll')) return ownCall(s,'replaceAll',arguments);
      var rx = (re instanceof RegExp) ? new RegExp(re.source, 'g') : new RegExp(re, 'g');
      return String(s).replace(rx, rep); },
    // Groovy tokenize(delims) treats the argument as a SET OF CHARACTERS: 'a,b;c'
    // .tokenize(',;') is [a, b, c]. Splitting on the whole string returned one token [v4m45].
    // Empty tokens are dropped, as in Groovy.
    tokenize: function(s,d){ if (s == null) return [];
      var t = String(s);
      if (d == null) return t.split(/\s+/).filter(function(x){ return x.length > 0; });
      var set = String(d), out = [], cur = '';
      for (var i = 0; i < t.length; i++) {
        if (set.indexOf(t.charAt(i)) !== -1) { if (cur.length) out.push(cur); cur = ''; }
        else cur += t.charAt(i); }
      if (cur.length) out.push(cur);
      return out; },
    padLeft: function(s,n,p){ s = String(s); p = p == null ? ' ' : p; while (s.length < n) s = p + s; return s; },
    padRight: function(s,n,p){ s = String(s); p = p == null ? ' ' : p; while (s.length < n) s = s + p; return s; },
    isNumber: function(s){ if (s == null || s === '') return false; return !isNaN(Number(s)); },
    toInteger: function(x){ return parseInt(x, 10); },
    toFloat: function(x){ return parseFloat(x); }, toDouble: function(x){ return parseFloat(x); },
    toBoolean: function(x){ return String(x).trim().toLowerCase() === 'true'; },
    times: function(n,f){ for (var i = 0; i < n; i++) f(i); },
    metaClass: function(o){ var names = {}, methods = [];
      if (o != null) { Object.getOwnPropertyNames(o).forEach(function(n){ if (typeof o[n] === 'function') names[n] = 1; });
        for (var p = Object.getPrototypeOf(o); p && p !== Object.prototype; p = Object.getPrototypeOf(p))
          Object.getOwnPropertyNames(p).forEach(function(n){ if (n !== 'constructor' && n.indexOf('$gs') !== 0 && typeof o[n] === 'function') names[n] = 1; }); }
      Object.keys(names).forEach(function(n){ methods.push({name: n}); });
      return { methods: methods }; },
    cls: function(o){ var n = 'Object';
      if (o == null) n = 'null'; else if (typeof o === 'string') n = 'String';
      else if (typeof o === 'number') n = 'Number'; else if (typeof o === 'boolean') n = 'Boolean';
      else if (isArr(o)) n = 'ArrayList'; else if (o.constructor && o.constructor.name) n = o.constructor.name;
      return { name: n, simpleName: n, getSimpleName: function(){ return n; }, getName: function(){ return n; }, toString: function(){ return n; } }; }
  };
  return D;
})();
// grooscript-runtime globals some app code calls bare. Under V4, Groovy maps/lists ARE
// plain JS values, so the gs conversion helpers become identity functions when absent.
var _self;   // lexical-owner fallback for closures emitted outside a class context
var toJsObj = (typeof toJsObj !== 'undefined') ? toJsObj : function(x){ return x; };
var toGroovy = (typeof toGroovy !== 'undefined') ? toGroovy : function(x){ return x; };
var toJavascript = (typeof toJavascript !== 'undefined') ? toJavascript : function(x){ return x; };
var toJsMap = (typeof toJsMap !== 'undefined') ? toJsMap : function(x){ return x; };
var toJsArray = (typeof toJsArray !== 'undefined') ? toJsArray : function(x){ return x; };
