// GroovES runtime (no grooscript gs.*; iOS 13.0 / old-WebView safe). $v guards against an older copy already on the page.
var D$ = (typeof D$ !== 'undefined' && D$.$v >= 4) ? D$ : (function(){
  var isArr = Array.isArray;
  function isPlain(x){ if (x == null || typeof x !== 'object') return false;
    var p = Object.getPrototypeOf(x); return p === Object.prototype || p === null; }
  function truthy(x){ if (x == null) return false; if (isArr(x)) return x.length > 0;
    if (typeof x === 'string') return x.length > 0; if (typeof x === 'number') return x !== 0;
    if (isPlain(x)) return Object.keys(x).length > 0;
    // An EMPTY collection is falsey in Groovy, and `as Set` / new HashSet() are real JS
    // Sets, which are neither arrays nor plain objects -- so an empty one read TRUE.
    if (typeof Set !== 'undefined' && (x instanceof Set || x instanceof Map)) return x.size > 0;
    if (typeof x === 'object' && typeof x.$gsBind === 'function' && typeof x.asBoolean === 'function') return !!x.asBoolean();
    return !!x; }
  function eq(a,b){ if (a === b) return true; if (a == null || b == null) return a == b;
    // A Set is UNORDERED, and JSON.stringify renders EVERY Set as {} -- so the structural
    // branch below made ([1] as Set) == ([2] as Set) true. Compare membership.
    if (typeof Set !== 'undefined' && (a instanceof Set || b instanceof Set)) {
      if (!(a instanceof Set) || !(b instanceof Set) || a.size !== b.size) return false;
      var same = true; a.forEach(function(v){ if (same && !setHas(b, v)) same = false; }); return same; }
    if (a instanceof Cls || b instanceof Cls) { var ka = clsOf(a), kb = clsOf(b); return ka !== null && kb !== null && ka.name === kb.name; }
    if (typeof a === 'object' && typeof b === 'object') {
      // An instance of an emitted class is equal by its own equals(), else only to itself --
      // Groovy's rule. Structural comparison is for maps and lists.
      // Comparable decides first, as it does in Groovy.
      if (typeof a.$gsBind === 'function') {
        if (typeof a.compareTo === 'function' && b.constructor === a.constructor && implementsName(a, 'Comparable')) return a.compareTo(b) === 0;
        return typeof a.equals === 'function' ? !!a.equals(b) : false; }
      if (isArr(a) && isArr(b)) return eqList(a, b);
      if (isPlain(a) && isPlain(b)) return eqMap(a, b);
      try { return JSON.stringify(a) === JSON.stringify(b); } catch(e) { return false; } }
    return a == b; }
  // Elements and map values: lists and maps compare by content in any key order, instances by
  // their own rule. Primitives are equal only to their own type here.
  var depth = 0;
  function eqIn(a, b){ if (a === b) return true; if (a == null || b == null) return a == b;
    if (typeof a !== 'object' || typeof b !== 'object') return a !== a && b !== b;
    if (depth > 200) return false;
    depth++; try { return eq(a, b); } finally { depth--; } }
  function eqList(a, b){ if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (!eqIn(a[i], b[i])) return false; return true; }
  function eqMap(a, b){ function ks(m){ return Object.keys(m).filter(function(k){ return m[k] !== undefined && typeof m[k] !== 'function'; }); }
    var ka = ks(a); if (ka.length !== ks(b).length) return false;
    return ka.every(function(k){ return hasOwn.call(b, k) && eqIn(a[k], b[k]); }); }
  // Set membership is equals(), not identity.
  function setFind(s, x){ if (s.has(x)) return x; if (x === null || typeof x !== 'object') return undefined;
    var hit; s.forEach(function(v){ if (hit === undefined && v !== null && typeof v === 'object' && eq(v, x)) hit = v; }); return hit; }
  function setHas(s, x){ return s.has(x) || setFind(s, x) !== undefined; }
  function setAdd(s, x){ if (setHas(s, x)) return false; s.add(x); return true; }
  function implementsName(x, n){ var f = x != null && x.constructor && x.constructor.__ifaces; return !!f && f.indexOf(n) !== -1; }
  // ---- Map keys. A map is a plain object, whose keys are strings. The keys that were NOT
  // strings are remembered beside it, in insertion order, so iterating gives back 1 and not '1'.
  // A sorted map is one whose table carries a comparator.
  var KEYS = new WeakMap(), keyed = false;
  function keyStr(k){ return typeof k === 'string' ? k : (k !== null && typeof k === 'object' ? str(k) : String(k)); }
  function keyTable(m){ var t = KEYS.get(m); if (!t) { t = new Map(); Object.keys(m).forEach(function(k){ t.set(k, k); }); KEYS.set(m, t); keyed = true; } return t; }
  function put(m, k, v){ var t;
    if (typeof k !== 'string') { t = keyTable(m); var ks = keyStr(k); if (!t.has(ks)) t.set(ks, k); m[ks] = v; return v; }
    if (keyed && (t = KEYS.get(m)) && !t.has(k)) t.set(k, k);
    m[k] = v; return v; }
  function keysOf(m){ var t = keyed ? KEYS.get(m) : undefined, r = [];
    if (!t) return Object.keys(m);
    t.forEach(function(k, ks){ if (hasOwn.call(m, ks)) r.push(k); else t.delete(ks); });
    Object.keys(m).forEach(function(k){ if (!t.has(k)) r.push(k); });
    return t.$cmp ? r.sort(t.$cmp) : r; }
  function mget(m, k){ return m[typeof k === 'object' ? keyStr(k) : k]; }
  function copyMap(m){ var r = {}; entries(m).forEach(function(e){ put(r, e.key, e.value); }); return r; }
  // ---- Immutable lists, sets and maps are remembered by identity.
  var IMM = null;
  function immut(x){ if (x !== null && typeof x === 'object') { if (!IMM) IMM = new WeakSet(); IMM.add(x); } return x; }
  function chk(o){ if (IMM !== null && o !== null && typeof o === 'object' && IMM.has(o)) throw new (exc('UnsupportedOperationException'))(); }
  var MUT = { push:1, pop:1, shift:1, unshift:1, splice:1, set:1, put:1, putAt:1, delete:1, add:1, addFirst:1, addLast:1, removeAt:1, removeLast:1,
    removeFirst:1, removeIf:1, retainAll:1, removeElement:1, swap:1, shuffle:1, putIfAbsent:1, computeIfAbsent:1, computeIfPresent:1, compute:1, merge:1, poll:1, reverse:1 };
  // ---- Regular expressions. Java syntax JavaScript lacks is translated: leading flags (?i),
  // POSIX classes, \A \z \h \R \Q..\E, possessive quantifiers and atomic groups.
  var RXC = new Map(), RXNEED = /\\[pPhAzZQR]|\(\?[a-zA-Z>]|[*+?}]\+/;
  var POSIX = { Alpha: 'a-zA-Z', Digit: '0-9', Alnum: 'a-zA-Z0-9', Upper: 'A-Z', Lower: 'a-z', Space: '\\s', XDigit: '0-9a-fA-F', Blank: ' \\t',
    Punct: '!-\\/:-@\\[-`{-~', ASCII: '\\x00-\\x7F', Cntrl: '\\x00-\\x1F\\x7F', Graph: '!-~', Print: ' -~' };
  function re(x, fl){ if (x instanceof RegExp) return x; x = String(x); fl = fl || '';
    var key = fl + '/' + x, hit = RXC.get(key); if (hit) return hit;
    var src = x, m;
    if (RXNEED.test(src)) {
      while ((m = /^\(\?([imsxud]+)\)/.exec(src)) !== null) { src = src.slice(m[0].length);
        if (m[1].indexOf('x') !== -1) src = src.replace(/\\#/g, '\\x23').replace(/#[^\n]*/g, '').replace(/(\\\s)|\s+/g, function(w, e){ return e ? '\\x20' : ''; });
        m[1].replace(/[^ims]/g, '').split('').forEach(function(f){ if (fl.indexOf(f) === -1) fl += f; }); }
      var out = '', i = 0, inCls = false;
      while (i < src.length) { var c = src.charAt(i);
        if (c === '\\') { var d = src.charAt(i + 1);
          if (d === 'Q') { var e = src.indexOf('\\E', i + 2); if (e === -1) e = src.length; out += quote(src.slice(i + 2, e)); i = e + 2; continue; }
          if ((d === 'p' || d === 'P') && (m = /^\{(\w+)\}/.exec(src.slice(i + 2)))) { var px = POSIX[m[1]];
            if (px) out += inCls && d === 'p' ? px : '[' + (d === 'P' ? '^' : '') + px + ']';
            else { out += '\\' + d + '{' + (m[1] === 'IsAlphabetic' || m[1] === 'javaLetter' ? 'L' : m[1] === 'IsDigit' ? 'Nd' : m[1]) + '}'; if (fl.indexOf('u') === -1) fl += 'u'; }
            i += 2 + m[0].length; continue; }
          if (d === 'h') { out += inCls ? ' \\t\\xA0' : '[ \\t\\xA0]'; i += 2; continue; }
          if (!inCls && (d === 'A' || d === 'z' || d === 'Z')) { out += d === 'A' ? '^' : '$'; i += 2; continue; }
          if (!inCls && d === 'R') { out += '(?:\\r\\n|\\n|\\r)'; i += 2; continue; }
          out += c + d; i += 2; continue; }
        if (c === '[' && !inCls) inCls = true; else if (c === ']' && inCls) inCls = false;
        else if (!inCls && src.substr(i, 3) === '(?>') { out += '(?:'; i += 3; continue; }
        else if (!inCls && c === '+' && /(^|[^\\])([*+?]|\{\d+(,\d*)?\})$/.test(out)) { i++; continue; }
        out += c; i++; }
      src = out; }
    var rx = new RegExp(src, fl); if (RXC.size > 500) RXC.clear(); RXC.set(key, rx); return rx; }
  function quote(x){ return String(x).replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&'); }
  function rxg(x){ var q = re(x); return new RegExp(q.source, q.flags.indexOf('g') === -1 ? q.flags + 'g' : q.flags); }
  function rxFull(x){ var q = re(x); return new RegExp('^(?:' + q.source + ')$', q.flags.replace('g', '')); }
  // Replacement text is Java's: $1 is a group, ${name} a named one, \$ a dollar sign.
  function jrep(t){ t = str(t); return t.replace(/\\([\s\S])|\$\{(\w+)\}|\$(?!\d)/g, function(m, e, n){ return n ? '$<' + n + '>' : (e === undefined || e === '$' ? '$$' : e); }); }
  // A closure replacing matches gets the match, or the match and its groups: spread, or as one list.
  function repFn(f){ return function(){ var a = slice(arguments); if (typeof a[a.length - 1] === 'object') a.pop(); a = a.slice(0, a.length - 2);
    a = a.map(function(v){ return v === undefined ? null : v; });
    return str(a.length === 1 ? f(a[0]) : (f.length >= 2 ? f.apply(null, a) : f(a))); }; }
  // ---- Classes as values. x.getClass(), String, List and a class of the program all answer
  // the same questions; a built-in type is known by its token, an emitted one by its constructor.
  var PKG = { String:'java.lang.', Integer:'java.lang.', Long:'java.lang.', Double:'java.lang.', Boolean:'java.lang.', Object:'java.lang.', Number:'java.lang.',
    BigDecimal:'java.math.', BigInteger:'java.math.', Closure:'groovy.lang.', IntRange:'groovy.lang.', Date:'java.util.', Pattern:'java.util.regex.' };
  class Cls { constructor(n, C){ this.name = C ? n : (PKG[n] || 'java.util.') + n; this.simpleName = n; Object.defineProperty(this, '$c', { value: C || null }); }
    getName(){ return this.name; } getSimpleName(){ return this.simpleName; } getTypeName(){ return this.name; } getCanonicalName(){ return this.name; }
    getSuperclass(){ if (!this.$c) return this.simpleName === 'Object' ? null : clsOf(Object); var P = Object.getPrototypeOf(this.$c); return clsOf(P === Function.prototype ? Object : P); }
    isInstance(x){ return this.$c ? x instanceof this.$c : D.isa(x, this.simpleName); }
    isAssignableFrom(k){ k = clsOf(k); return k !== null && (k.name === this.name || this.simpleName === 'Object' || !!(this.$c && k.$c && k.$c.prototype instanceof this.$c)); }
    newInstance(){ return new (Function.prototype.bind.apply(this.$c, [null].concat(slice(arguments))))(); }
    getEnumConstants(){ return this.$c && this.$c.$gsEnum ? this.$c.values() : null; } isEnum(){ return !!(this.$c && this.$c.$gsEnum); }
    cast(x){ return x; } isCase(x){ return this.isInstance(x); } hashCode(){ return D.hash(this.name); } toString(){ return 'class ' + this.name; } }
  var CLSC = new WeakMap(), CLSN = {};
  function clsNamed(n){ return CLSN[n] || (CLSN[n] = new Cls(n)); }
  // The built-in type a value names, or null: String (JavaScript's own), D$.J.List, ...
  function tok(C){ if (C == null) return null; if (typeof C === 'object') return typeof C.$t === 'string' ? C.$t : null;
    return C === String ? 'String' : C === Number ? 'Number' : C === Boolean ? 'Boolean' : C === Object ? 'Object' : C === Date ? 'Date' : C === Array ? 'List' :
      C === Set ? 'Set' : C === Map ? 'Map' : C === Function ? 'Closure' : C === RegExp ? 'Pattern' : null; }
  function clsOf(C){ if (C instanceof Cls) return C; var t = tok(C); if (t) return clsNamed(t);
    if (typeof C !== 'function') return null; var k = CLSC.get(C); if (!k) CLSC.set(C, k = new Cls(C.name, C)); return k; }
  // ---- One entry of a map, and java.util.Iterator.
  class Entry { constructor(k, v){ this.key = k; this.value = v; } getKey(){ return this.key; } getValue(){ return this.value; } toString(){ return str(this.key) + '=' + str(this.value); } }
  class Iter { constructor(a){ this.$a = a; this.$n = 0; } hasNext(){ return this.$n < this.$a.length; }
    next(){ if (this.$n >= this.$a.length) throw new (exc('NoSuchElementException'))(); return this.$a[this.$n++]; }
    remove(){ this.$a.splice(--this.$n, 1); } [Symbol.iterator](){ return this.$a.slice(this.$n)[Symbol.iterator](); } }
  function drain(it){ var r = []; while (truthy(it.hasNext())) r.push(it.next()); return r; }
  // An object without a toString() prints as Class@hash. The hash is its own hashCode() when it
  // has one, else a number given to it the first time it is asked.
  var IDS = new WeakMap(), idn = 0x1b2c3d;
  function idHash(x){ if (x === null || (typeof x !== 'object' && typeof x !== 'function')) return x == null ? 0 : D.hash(x);
    var h = IDS.get(x); if (h === undefined) IDS.set(x, h = (idn = (Math.imul(idn, 1103515245) + 12345) & 0x7fffffff)); return h; }
  class TreeSet extends Set { constructor(xs, c){ super(); this.$cmp = c || cmp; (xs || []).forEach(function(v){ setAdd(this, v); }, this); }
    values(){ return this.$s()[Symbol.iterator](); } keys(){ return this.values(); } [Symbol.iterator](){ return this.values(); }
    forEach(f){ this.$s().forEach(function(v){ f(v, v, this); }, this); }
    $s(){ var r = []; Set.prototype.forEach.call(this, function(v){ r.push(v); }); return this.$cmp ? r.sort(this.$cmp) : r; } }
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
  // An emitted class is known by its $gsBind: a precompiled script may not keep the source text.
  function isClass(f){ return typeof f === 'function' && (f.prototype != null && typeof f.prototype.$gsBind === 'function' || /^class[\s{]/.test(Function.prototype.toString.call(f))); }
  function slice(a, n){ return Array.prototype.slice.call(a, n || 0); }
  // ---- Exceptions. Each Java exception name is a real JS class, built on first use, in
  // Java's own hierarchy -- so `catch (IllegalStateException e)` can tell what it caught.
  var EXP = { Exception:'Throwable', RuntimeException:'Exception', IllegalArgumentException:'RuntimeException',
    IllegalStateException:'RuntimeException', NullPointerException:'RuntimeException', ArithmeticException:'RuntimeException',
    ClassCastException:'RuntimeException', IndexOutOfBoundsException:'RuntimeException', UnsupportedOperationException:'RuntimeException',
    ConcurrentModificationException:'RuntimeException', NoSuchElementException:'RuntimeException', SecurityException:'RuntimeException',
    NumberFormatException:'IllegalArgumentException', ArrayIndexOutOfBoundsException:'IndexOutOfBoundsException',
    StringIndexOutOfBoundsException:'IndexOutOfBoundsException', IOException:'Exception', FileNotFoundException:'IOException',
    InterruptedException:'Exception', TimeoutException:'Exception', CloneNotSupportedException:'Exception', ParseException:'Exception', DateTimeException:'RuntimeException', DateTimeParseException:'DateTimeException', UnsupportedTemporalTypeException:'DateTimeException', ZoneRulesException:'DateTimeException',
    GroovyRuntimeException:'RuntimeException', MissingMethodException:'GroovyRuntimeException', MissingPropertyException:'GroovyRuntimeException',
    GroovyCastException:'ClassCastException', ReadOnlyPropertyException:'MissingPropertyException', Error:'Throwable', AssertionError:'Error', PowerAssertionError:'AssertionError',
    VirtualMachineError:'Error', StackOverflowError:'VirtualMachineError', OutOfMemoryError:'VirtualMachineError', LinkageError:'Error',
    NoSuchMethodError:'LinkageError', NoSuchFieldError:'LinkageError', NotImplementedError:'Error' };
  var EXPKG = { IOException:'java.io.', FileNotFoundException:'java.io.', NoSuchElementException:'java.util.',
    ConcurrentModificationException:'java.util.', TimeoutException:'java.util.concurrent.', ParseException:'java.text.', DateTimeException:'java.time.', DateTimeParseException:'java.time.format.', UnsupportedTemporalTypeException:'java.time.temporal.', ZoneRulesException:'java.time.zone.',
    GroovyRuntimeException:'groovy.lang.', MissingMethodException:'groovy.lang.', MissingPropertyException:'groovy.lang.',
    ReadOnlyPropertyException:'groovy.lang.', GroovyCastException:'org.codehaus.groovy.runtime.typehandling.', PowerAssertionError:'org.codehaus.groovy.runtime.powerassert.' };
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
  function lazy(c){ return c !== null && typeof c === 'object' && typeof c.next === 'function' && typeof c[Symbol.iterator] === 'function' && typeof c.hasNext !== 'function'; }
  function pull(it, n){ var r = [], st; while (n-- > 0 && !(st = it.next()).done) r.push(st.value); return r; }
  function chainOf(c){ return isArr(c) ? c : [c]; }
  function dgHas(d, n){ if (d == null || (typeof d !== 'object' && typeof d !== 'function')) return false;
    if (n in d) return true; var c = n.charAt(0).toUpperCase() + n.slice(1);
    return typeof d['get' + c] === 'function' || typeof d.propertyMissing === 'function' || typeof d.getProperty === 'function'; }
  function dgCan(d, n){ return d != null && (typeof d[n] === 'function' || typeof d.methodMissing === 'function' ||
    (typeof d === 'object' && isArr(d) && (GDKN[n] === 1 || own1(LIST, n))) || (isPlain(d) && (GDKN[n] === 1 || own1(MAP, n) || n === 'put' || n === 'get'))); }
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
      signum: function(x){ return x > 0 ? 1 : (x < 0 ? -1 : 0); }, toBinaryString: function(x){ return (x >>> 0).toString(2); }, toHexString: function(x){ return (x >>> 0).toString(16); }, toOctalString: function(x){ return (x >>> 0).toString(8); },
      bitCount: function(x){ var n = 0; for (x >>>= 0; x; x &= x - 1) n++; return n; }, numberOfLeadingZeros: Math.clz32, hashCode: function(x){ return x | 0; } },
    Double: { MAX_VALUE: Number.MAX_VALUE, MIN_VALUE: Number.MIN_VALUE, NaN: NaN, POSITIVE_INFINITY: Infinity, NEGATIVE_INFINITY: -Infinity,
      parseDouble: pnum, valueOf: pnum, isNaN: function(x){ return x !== x; }, toString: function(x){ return String(x); }, compare: cmp, max: Math.max, min: Math.min },
    Boolean: { TRUE: true, FALSE: false, parseBoolean: function(x){ return String(x).toLowerCase() === 'true'; }, valueOf: function(x){ return x === true || String(x).toLowerCase() === 'true'; } },
    Character: { isAlphabetic: function(c){ return c.toLowerCase() !== c.toUpperCase(); }, toString: function(c){ return String(c); }, isDigit: function(c){ return /^[0-9]$/.test(c); }, isLetter: function(c){ return c.toLowerCase() !== c.toUpperCase(); },
      isLetterOrDigit: function(c){ return /^[0-9]$/.test(c) || c.toLowerCase() !== c.toUpperCase(); }, isWhitespace: function(c){ return /^\s$/.test(c); },
      isUpperCase: function(c){ return c !== c.toLowerCase(); }, isLowerCase: function(c){ return c !== c.toUpperCase(); },
      toUpperCase: function(c){ return String(c).toUpperCase(); }, toLowerCase: function(c){ return String(c).toLowerCase(); },
      getNumericValue: function(c){ return parseInt(c, 36); }, valueOf: function(c){ return c; } },
    System: { currentTimeMillis: function(){ return Date.now(); },
      nanoTime: function(){ return Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) * 1e6); },
      getProperty: function(k, d){ return d === undefined ? null : d; }, getenv: function(){ return null; }, lineSeparator: function(){ return '\n'; },
      identityHashCode: function(x){ return idHash(x); },
      arraycopy: function(a, i, b, j, n){ a.slice(i, i + n).forEach(function(v, k){ b[j + k] = v; }); },
      out: { println: function(x){ console.log(arguments.length ? str(x) : ''); }, print: function(x){ D.print(str(x)); },
        printf: function(f){ D.print(D.fmt(f, slice(arguments, 1))); } },
      err: { println: function(x){ console.error(arguments.length ? str(x) : ''); }, print: function(x){ console.error(str(x)); } } },
    Arrays: { asList: function(){ return slice(arguments); }, toString: function(a){ return str(a); }, sort: function(a){ return a.sort(cmp); },
      fill: function(a, v){ for (var i = 0; i < a.length; i++) a[i] = v; }, copyOf: function(a, n){ var r = a.slice(0, n); while (r.length < n) r.push(typeof a[0] === 'number' ? 0 : null); return r; },
      copyOfRange: function(a, i, j){ return a.slice(i, j); }, equals: eq, deepEquals: eq, deepToString: function(a){ return str(a); }, hashCode: function(a){ return D.hash(a); },
      stream: function(a){ return D.mc(a, 'stream', []); } },
    Collections: { emptyList: function(){ return []; }, emptyMap: function(){ return {}; }, emptySet: function(){ return new Set(); },
      singletonList: function(x){ return immut([x]); }, singleton: function(x){ return immut(new Set([x])); },
      unmodifiableList: function(x){ return immut(x.slice()); }, unmodifiableMap: function(x){ return immut(copyMap(x)); }, unmodifiableSet: function(x){ return immut(D.clone(x)); },
      unmodifiableCollection: function(x){ return immut(D.clone(x)); }, synchronizedList: function(x){ return x; }, synchronizedMap: function(x){ return x; },
      nCopies: function(n, x){ var r = []; while (n-- > 0) r.push(x); return immut(r); }, frequency: function(c, x){ return D.count(c, x); }, shuffle: function(l){ LIST.shuffle(l); },
      swap: function(l, i, j){ D.bgdk(l, 'swap', [i, j]); }, addAll: function(c){ return D.addAll(c, slice(arguments, 1)); }, disjoint: function(a, b){ return D.bgdk(toArr(a), 'disjoint', [b]); },
      reverseOrder: function(f){ return function(x, y){ return cmpBy(f)(y, x); }; }, binarySearch: function(l, x){ var i = LIST.partitionPoint(l, function(v){ return cmp(v, x) < 0; }); return eq(l[i], x) ? i : -i - 1; }, sort: function(l, c){ return D.sort(l, c); }, reverse: function(l){ l.reverse(); },
      max: function(l, f){ return D.max(l, f); }, min: function(l, f){ return D.min(l, f); } },
    Objects: { hash: function(){ return D.hash(slice(arguments)); }, hashCode: function(x){ return D.hash(x); }, requireNonNullElse: function(x, d){ return x == null ? d : x; },
      equals: eq, isNull: function(x){ return x == null; }, nonNull: function(x){ return x != null; },
      requireNonNull: function(x, m){ if (x == null) throw new (exc('NullPointerException'))(m); return x; },
      toString: function(x, d){ return x == null && d !== undefined ? d : str(x); } },
    Closure: { OWNER_FIRST: 0, DELEGATE_FIRST: 1, OWNER_ONLY: 2, DELEGATE_ONLY: 3, TO_SELF: 4, IDENTITY: function(x){ return x; } },
    StringBuilder: SB, StringBuffer: SB, StringWriter: SB,
    Pattern: { CASE_INSENSITIVE: 2, COMMENTS: 4, MULTILINE: 8, DOTALL: 32, UNICODE_CASE: 64, compile: function(x, f){ f = f || 0; return re((f & 4 ? '(?x)' : '') + x, (f & 2 ? 'i' : '') + (f & 8 ? 'm' : '') + (f & 32 ? 's' : '')); },
      quote: quote, matches: function(p, x){ return D.matches(x, p); } },
    Matcher: { quoteReplacement: function(x){ return String(x).replace(/[\\$]/g, '\\$&'); } },
    RoundingMode: {}, Comparator: { naturalOrder: function(){ return function(a, b){ return cmp(a, b); }; }, reverseOrder: function(){ return function(a, b){ return cmp(b, a); }; },
      comparing: function(f, c){ var g = function(v){ return f(v); }; return function(x, y){ return cmpBy(g, c)(x, y); }; },
      nullsFirst: function(c){ return function(a, b){ return a == null || b == null ? (a == null ? (b == null ? 0 : -1) : 1) : cmpBy(c)(a, b); }; },
      nullsLast: function(c){ return function(a, b){ return a == null || b == null ? (a == null ? (b == null ? 0 : 1) : -1) : cmpBy(c)(a, b); }; } },
    List: { of: function(){ return immut(slice(arguments)); }, copyOf: function(c){ return immut(toArr(c).slice()); } }
  };
  ['UP', 'DOWN', 'CEILING', 'FLOOR', 'HALF_UP', 'HALF_DOWN', 'HALF_EVEN'].forEach(function(n){ J.RoundingMode[n] = n; });
  ['Int', 'Long', 'Double'].forEach(function(n){ J.Comparator['comparing' + n] = J.Comparator.comparing; });
  J.Long = Object.assign({}, J.Integer, { MAX_VALUE: 9223372036854775807, MIN_VALUE: -9223372036854775808, parseLong: pint });
  J.BigInteger = Object.assign({}, J.Integer, { ZERO: 0, ONE: 1, TEN: 10 });
  J.Float = Object.assign({}, J.Double, { parseFloat: pnum });
  J.BigDecimal = Object.assign({}, J.Double, { ZERO: 0, ONE: 1, TEN: 10 });
  J.Short = Object.assign({}, J.Integer); J.Byte = Object.assign({}, J.Integer);
  // Every built-in type can be used as a value: grep(Integer), x in List, switch labels, x.class == Integer.
  ['ArrayList', 'LinkedList', 'Collection', 'Iterable', 'HashSet', 'LinkedHashSet', 'TreeSet', 'HashMap', 'LinkedHashMap', 'TreeMap', 'CharSequence', 'GString', 'Comparable', 'Range', 'Enum'].forEach(function(n){ J[n] = {}; });
  Object.keys(J).forEach(function(n){ if (typeof J[n] === 'object') Object.defineProperty(J[n], '$t', { value: n }); });
  function entries(m){ return keysOf(m).map(function(k){ return new Entry(k, mget(m, k)); }); }
  function callE(f, e, i){ return f.length >= 2 ? f(e.key, e.value, i) : f(e, i); }
  // A closure with several parameters handed a LIST of that many elements receives it
  // spread, as Groovy does: [[1, 2], [3, 4]].each { a, b -> }. Any other element keeps
  // (value, index), which Groovy rejects and existing callers rely on.
  function newMap2(ps){ var r = {}; ps.forEach(function(p){ putPair(r, p); }); return r; }
  function trSet(x){ return String(x).replace(/([^-])-([^-])/g, function(m, a, b){ var r = '', i = a.charCodeAt(0), e = b.charCodeAt(0), d = i <= e ? 1 : -1; for (; d > 0 ? i <= e : i >= e; i += d) r += String.fromCharCode(i); return r; }); }
  function call1(f, v, i){ return f.length >= 2 ? (isArr(v) && v.length === f.length ? f.apply(null, v) : f(v, i)) : f(v); }
  // receivers with their OWN method (or Groovy methodMissing, as a proxy has) win
  function own(x, n){ if (x == null || isArr(x) || typeof x === 'string') return false;
    if (typeof x[n] === 'function') return true;  // a plain object holding functions ({find, findAll, ...}) delegates to its real method, not GDK map-collection logic
    return !isPlain(x) && typeof x.methodMissing === 'function'; }
  // Built-ins every JS function carries. The static-through-instance fallback must skip
  // these: gs.map's minified ctor `q` has .length = 0 (arity), which made
  // `graphData.length == 0` true on a NON-empty map (RXME Admin dashboard breaker).
  // 'caller'/'arguments' also THROW on access for strict-mode class constructors.
  var FN_BUILTINS = { length: 1, name: 1, prototype: 1, caller: 1, arguments: 1 };
  // forward ALL original call args (D$ helper signatures are narrower than e.g.
  // forerunner's find(query, options, cb)); fall back to methodMissing dispatch
  // Groovy OPERATOR OVERLOADING: a class defining plus/minus/multiply/div/mod/leftShift/
  // rightShift takes precedence over the built-in rule for that operator.
  // Deliberately NOT own(): own() also accepts methodMissing, which would turn `proxy + x`
  // into a `plus` call on a proxy object. Maps and arrays keep their own semantics.
  function opOv(a, n){ return a != null && typeof a === 'object' && typeof a[n] === 'function' && !isArr(a) && !isPlain(a) &&
    !(a instanceof Date) && !(a instanceof Set); }
  function ownCall(c, n, args){ var rest = Array.prototype.slice.call(args, 1); var f = c[n];
    if (typeof f === 'function') return f.apply(c, rest);
    var r = c.methodMissing(n, rest);
    return (r === undefined || r === null) ? c : r; }  // gs parity: proxies chain (.add(x).do())
  var SETTERS = new Map();   // property name -> 'setName'
  function setterOf(p){ var n = SETTERS.get(p); if (n === undefined) { if (SETTERS.size > 4096) SETTERS.clear(); SETTERS.set(p, n = 'set' + p.charAt(0).toUpperCase() + p.slice(1)); } return n; }
  var GETTERS = new Map();   // property name -> ['getName', 'isName']
  function gp(o,p){ if (o == null) return null;
    // A stored value of an emitted object, when no getter stands in front of it.
    if (typeof o === 'object' && typeof o.$gsBind === 'function') { var fv = o[p], fg;
      if (fv !== undefined && typeof fv !== 'function' && (fg = GETTERS.get(p)) !== undefined && o[fg[0]] === undefined && o[fg[1]] === undefined && o.getProperty === undefined) return fv; }
    // Groovy IMPLICIT SPREAD: list.foo means list*.foo. A REAL List property still wins --
    // [1,2].size is 2, not [null,null] -- but a METHOD name does not ([[a:1]].keySet is
    // [null] in real Groovy). A missing key on an element yields null, so
    // [[a:1],[b:2]].a is [1, null], and it chains: [[a:[b:1]]].a.b is [1].
    if (isArr(o)) { if (p === 'size') return o.length;
      var _av = o[p]; if (_av !== undefined) return _av;
      if (o.$rg && (p === 'from' || p === 'to')) return o.length ? (p === 'from' ? o[0] : o[o.length - 1]) : o.$rg[p === 'from' ? 0 : 1];
      if (o.$m && (p === 'count')) return o.length;
      if ((p === 'first' || p === 'last') && o.length && !o.some(function(e){ return e !== null && typeof e === 'object' && p in e; })) return p === 'first' ? o[0] : o[o.length - 1];
      return o.map(function(_e){ return _e == null ? null : gp(_e, p); }); }
    var obj = typeof o === 'object', v;
    if (obj && isPlain(o)) {   // a map: the key, or its withDefault value
      v = o[p]; if (v === undefined && o.$dflt && typeof p === 'string') { v = o.$dflt(p); o[p] = v; }
      return v; }
    if (obj && typeof o.getProperty === 'function') return o.getProperty(p);
    v = o[p];
    if (typeof o === 'function') {   // a closure's own properties
      if (p === 'maximumNumberOfParameters') return o.$max !== undefined ? o.$max : o.length;
      if (p === 'parameterTypes') return new Array(o.$max !== undefined ? o.$max : o.length);
      if (p === 'delegate' || p === 'resolveStrategy' || p === 'owner' || p === 'thisObject') return v === undefined ? null : v;
      return v; }
    if (v === undefined && p === 'properties' && typeof o.$gsBind === 'function') { var pr = {};
      Object.keys(o).forEach(function(k){ if (typeof o[k] !== 'function' && k.charAt(0) !== '$') pr[k] = o[k]; }); return pr; }
    // map.withDefault { }: a missing key is computed, stored and returned
    if (v === undefined && o.$dflt && typeof p === 'string') { v = o.$dflt(p); o[p] = v; return v; }
    // Groovy reads a property THROUGH ITS GETTER whenever one exists: o.foo IS o.getFoo() /
    // o.isFoo(), and a bare field read only when neither is defined. Preferring the field
    // and falling back to the getter only when it was undefined returned the RAW field for
    // every class carrying both -- a silent wrong answer, never an error. It also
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
        // Groovy resolves statics through instances (config.staticField) -- but only
        // USER statics, never Function built-ins (length/name/prototype/...)
        if (o.constructor && !FN_BUILTINS[p] && o.constructor[p] !== undefined) return o.constructor[p];
        // Groovy propertyMissing hook (a service locator resolves names this way)
        if (typeof o.propertyMissing === 'function') return o.propertyMissing(p);
      }
    }
    if (v === undefined) {
      if (typeof o === 'string' && (p === 'chars' || p === 'bytes' || p === 'empty' || p === 'blank')) return D.bgdk(o, p === 'chars' || p === 'bytes' ? p : 'is' + D.capitalize(p), []);
      if (D.$xp) return D.$xp(o, p); }
    return v; }
  // ---- Date patterns, read as Java reads them: java.text.SimpleDateFormat for Date, and java.time's
  // DateTimeFormatter where `j` is set, whose letters differ in places. A pattern is a list of literals,
  // {c: letter, n: count} and {opt: [...]}. A date is its fields: y M d H m s n (nanoseconds) off (seconds) id (zone).
  var MONTHS = 'January,February,March,April,May,June,July,August,September,October,November,December'.split(',');
  var DAYS = 'Sunday,Monday,Tuesday,Wednesday,Thursday,Friday,Saturday'.split(',');
  var FLD = { y: 'YearOfEra', M: 'MonthOfYear', d: 'DayOfMonth', H: 'HourOfDay', m: 'MinuteOfHour', s: 'SecondOfMinute', n: 'NanoOfSecond', off: 'OffsetSeconds', id: 'ZoneId' };
  function raise(n, m){ throw new (exc(n))(m); }
  function pad(n, w){ var t = String(Math.abs(n)); while (t.length < w) t = '0' + t; return (n < 0 ? '-' : '') + t; }
  // Days since 1970-01-01 of a date in the ISO calendar.
  function epochDay(y, m, d){ if (m <= 2) y--; var era = Math.floor(y / 400), yoe = y - era * 400, doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468; }
  function weekday(e){ return ((e + 4) % 7 + 7) % 7; }   // 0 is Sunday
  var DPAT = new Map();
  function datePattern(p, j){ p = String(p); var key = (j ? 'j' : 's') + p, top = [], out = top, up = [], i = 0, k, c;
    if (DPAT.has(key)) return DPAT.get(key);
    function lit(t){ if (typeof out[out.length - 1] === 'string') out[out.length - 1] += t; else out.push(t); }
    while (i < p.length) { c = p.charAt(i);
      if (c === "'") { if (p.charAt(i + 1) === "'") { lit("'"); i += 2; continue; }
        for (k = i + 1; ; k++) { if (k >= p.length) raise('IllegalArgumentException', j ? 'Pattern ends with an incomplete string literal: ' + p : 'Unterminated quote');
          if (p.charAt(k) !== "'") lit(p.charAt(k)); else if (p.charAt(k + 1) === "'") { lit("'"); k++; } else break; }
        i = k + 1; continue; }
      if (/[A-Za-z]/.test(c)) { for (k = i; p.charAt(k) === c; k++);
        if ((j ? 'GuyDMLdQqYwWEecFahKkHmsSAnNVvzOXxZ' : 'GyYMLwWDdFEuaHkKhmsSzZX').indexOf(c) < 0) raise('IllegalArgumentException', j ? 'Unknown pattern letter: ' + c : "Illegal pattern character '" + c + "'");
        out.push({ c: c, n: k - i }); i = k; continue; }
      if (j && c === '[') { var o = { opt: [] }; out.push(o); up.push(out); out = o.opt; }
      else if (j && c === ']') { if (!up.length) raise('IllegalArgumentException', 'Pattern invalid as it contains ] without previous ['); out = up.pop(); }
      else lit(c);
      i++; }
    if (DPAT.size > 500) DPAT.clear();
    DPAT.set(key, top); return top; }
  function offsetText(sec, colon, parts){ var a = Math.abs(sec), h = Math.floor(a / 3600), m = Math.floor(a / 60) % 60, x = a % 60, q = colon ? ':' : '';
    return (sec < 0 ? '-' : '+') + pad(h, 2) + (parts > 1 || (parts === 1 && m) ? q + pad(m, 2) : '') + (parts > 2 && x ? q + pad(x, 2) : ''); }
  function zoneName(g, long){ if (/^(UTC|GMT|Z|UT)$/.test(g.id)) return g.id === 'Z' ? 'Z' : long ? (g.id === 'GMT' ? 'Greenwich Mean Time' : 'Coordinated Universal Time') : g.id;
    if (typeof Intl !== 'undefined' && g.at !== undefined && !/^[+-]/.test(g.id || '')) { var o = { timeZoneName: long ? 'long' : 'short' }; if (g.id) o.timeZone = g.id;
      var ps = new Intl.DateTimeFormat('en-US', o).formatToParts(new Date(g.at)).filter(function(x){ return x.type === 'timeZoneName'; }); if (ps.length) return ps[0].value; }
    return g.id || (g.off ? 'GMT' + offsetText(g.off, true, 2) : 'UTC'); }
  function dateOut(pat, g, j){ var out = '';
    function f(k){ if (g[k] === undefined) raise('UnsupportedTemporalTypeException', 'Unsupported field: ' + FLD[k]); return g[k]; }
    function name(t, n){ return n < 4 ? t.slice(0, 3) : n === 5 && j ? t.charAt(0) : t; }
    function yearText(y, n){ return n === 2 ? pad(((y % 100) + 100) % 100, 2) : (j && n > 3 && y > 9999 ? '+' : '') + pad(y, n); }
    function jan1(y){ return weekday(epochDay(y, 1, 1)); }
    function doy(){ return epochDay(f('y'), f('M'), f('d')) - epochDay(g.y, 1, 1) + 1; }
    function field(c, n){ var x, w;
      switch (c) {
        case 'y': x = f('y'); return yearText(x > 0 ? x : 1 - x, n);
        case 'u': return j ? yearText(f('y'), n) : pad(weekday(epochDay(g.y, g.M, g.d)) || 7, n);
        // weeks start on Sunday and the one holding 1 January is the first, as they do in en-US
        case 'Y': case 'w': x = doy(); w = Math.floor((x - 1 + jan1(g.y)) / 7) + 1; var next = w > 52 && x + 6 - weekday(epochDay(g.y, g.M, g.d)) > epochDay(g.y + 1, 1, 1) - epochDay(g.y, 1, 1);
          return c === 'w' ? pad(next ? 1 : w, n) : yearText(next ? g.y + 1 : g.y, n);
        case 'W': return pad(Math.floor((f('d') - 1 + weekday(epochDay(f('y'), f('M'), 1))) / 7) + 1, n);
        case 'F': return pad(Math.ceil(f('d') / 7), n);
        case 'M': case 'L': return n < 3 ? pad(f('M'), n) : name(MONTHS[f('M') - 1], n);
        case 'Q': case 'q': x = Math.ceil(f('M') / 3); return n < 3 ? pad(x, n) : n === 3 ? 'Q' + x : n === 4 ? x + ['st', 'nd', 'rd', 'th'][x - 1] + ' quarter' : String(x);
        case 'd': return pad(f('d'), n); case 'D': return pad(doy(), n);
        case 'E': return name(DAYS[weekday(epochDay(f('y'), f('M'), f('d')))], n);
        case 'e': case 'c': x = weekday(epochDay(f('y'), f('M'), f('d'))); return n < 3 ? pad(x + 1, n) : name(DAYS[x], n);
        case 'G': x = f('y') > 0; return j && n === 4 ? (x ? 'Anno Domini' : 'Before Christ') : j && n === 5 ? (x ? 'A' : 'B') : x ? 'AD' : 'BC';
        case 'a': return f('H') < 12 ? 'AM' : 'PM';
        case 'H': return pad(f('H'), n); case 'k': return pad(f('H') || 24, n); case 'K': return pad(f('H') % 12, n); case 'h': return pad(f('H') % 12 || 12, n);
        case 'm': return pad(f('m'), n); case 's': return pad(f('s'), n); case 'n': return pad(f('n'), n);
        case 'S': return j ? pad(f('n'), 9).slice(0, n) : pad(Math.floor(g.n / 1e6), n);
        case 'A': return pad((f('H') * 3600 + g.m * 60 + g.s) * 1000 + Math.floor(g.n / 1e6), n); case 'N': return pad((f('H') * 3600 + g.m * 60 + g.s) * 1e9 + g.n, n);
        case '$F': x = f('n'); return x ? '.' + pad(x, 9).replace(/0+$/, '') : '';
        case '$V': if (/^([+-]|Z$)/.test(f('id'))) raise('UnsupportedTemporalTypeException', 'Unsupported field: ZoneRegionId'); return g.id;
        case '$G': return f('off') ? offsetText(g.off, false, 2) : 'GMT';
        case 'X': if (f('off') === 0) return 'Z'; case 'x': return offsetText(f('off'), n === 3 || n === 5, n === 1 ? (j ? 1 : 0) : n > 3 ? 3 : 2);
        case 'Z': x = f('off'); return !j || n < 4 ? offsetText(x, false, 2) : n === 4 ? (x ? 'GMT' + offsetText(x, true, 2) : 'GMT') : x ? offsetText(x, true, 3) : 'Z';
        case 'O': x = f('off'); return 'GMT' + (!x ? '' : n === 4 ? offsetText(x, true, 2) : offsetText(x, true, 1).replace(/^(.)0/, '$1'));
        case 'V': return f('id'); case 'z': case 'v': if (j) f('id'); return zoneName(g, n > 3);
      } }
    for (var i = 0; i < pat.length; i++) { var t = pat[i];
      if (typeof t === 'string') out += t;
      else if (t.opt) { try { out += dateOut(t.opt, g, j); } catch (e) { if (!excIsa(e, 'UnsupportedTemporalTypeException')) throw e; } }
      else out += field(t.c, t.n); }
    return out; }
  function isNumField(t){ return t !== undefined && typeof t === 'object' && !t.opt && ('ML'.indexOf(t.c) >= 0 ? t.n < 3 : 'yuYDdHkKhmsSwWFnNA'.indexOf(t.c) >= 0); }
  // Reads text into the fields of g from position i. Answers the position after it, or -1 - the position that does not fit.
  function dateIn(pat, s, i, g, j){
    function word(list, n){ for (var len = 0; len < 2; len++) for (var k = 0; k < list.length; k++) { var w = len ? list[k].slice(0, 3) : list[k], got = s.substr(i, w.length);
        if (j && (n > 3) !== !len) continue;
        if (j ? got === w : got.toLowerCase() === w.toLowerCase()) { i += w.length; return k; } }
      return -1; }
    for (var q = 0; q < pat.length; q++) { var t = pat[q], c = t.c, n = t.n, m, v, st = i;
      if (typeof t === 'string') { if (s.substr(i, t.length) !== t) { for (v = 0; s.charAt(i + v) === t.charAt(v); v++); return -1 - (j ? i + (t.length > 1 ? 0 : v) : i + v); } i += t.length; continue; }
      if (t.opt) { var copy = Object.assign({}, g), r = dateIn(t.opt, s, i, copy, j); if (r >= 0) { Object.assign(g, copy); i = r; } continue; }
      if (isNumField(t)) {
        if (!j) while (/[ \t]/.test(s.charAt(i))) i++;
        m = /^\d*/.exec(s.slice(i))[0]; var w = m.length, follow = 0;
        for (v = q + 1; isNumField(pat[v]); v++) follow += pat[v].n;
        if (!j) { if (follow) w = Math.min(w, n); }
        else if ((n === 1 || ((c === 'y' || c === 'u') && n > 2)) && !(c === 'S')) { w = Math.min(w - follow, n === 1 && 'yu'.indexOf(c) < 0 && !follow ? 2 + (c === 'D' ? 1 : 0) + (c === 'n' ? 7 : 0) : 19); if (w < n || (n === 4 && w > 4 && s.charAt(i - 1) !== '+')) w = 0; }
        else w = w < n ? 0 : n;
        if (w <= 0) return -1 - st;
        m = m.slice(0, w); v = parseInt(m, 10); i += w;
        if (c === 'S') g.n = j ? parseInt((m + '00000000').slice(0, 9), 10) : v * 1e6;
        else if (c === 'y' || (c === 'u' && j)) { if (n === 2 && w === 2) { var base = j ? 2000 : new Date().getFullYear() - 80; v += Math.floor(base / 100) * 100; if (v < base) v += 100; } g.y = v; }
        else g[c === 'L' ? 'M' : c] = v;
        continue; }
      switch (c) {
        case 'M': case 'L': v = word(MONTHS, n); if (v < 0) return -1 - st; g.M = v + 1; break;
        case 'E': case 'e': case 'c': v = word(DAYS, n); if (v < 0) return -1 - st; g.E = v; break;
        case 'a': v = /^(am|pm)/i.exec(s.slice(i)); if (!v || (j && v[0] !== v[0].toUpperCase())) return -1 - st; g.a = v[0].toLowerCase() === 'pm' ? 1 : 0; i += 2; break;
        case 'G': v = /^(AD|BC)/i.exec(s.slice(i)); if (!v) return -1 - st; g.G = v[0].toUpperCase() === 'AD' ? 1 : 0; i += 2; break;
        case '$F': v = /^\.(\d{1,9})/.exec(s.slice(i)); if (!v) return -1 - st; g.n = parseInt((v[1] + '00000000').slice(0, 9), 10); i += v[0].length; break;
        default: v = s.slice(i);
          if ((c === 'V' || c === '$V' || ((c === 'z' || c === 'v') && j)) && (m = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+\/-]+)?/.exec(v))) { g.id = m[0]; i += m[0].length; if (/^(UTC|GMT|UT|Z)$/.test(m[0])) g.off = 0; break; }
          m = c === 'X' || c === 'Z' && n === 5 ? /^(?:Z|([+-])(\d\d):?(\d\d)?:?(\d\d)?)/.exec(v) : /^(?:(?:GMT|UTC|UT)?([+-])(\d\d?):?(\d\d)?:?(\d\d)?|GMT|UTC|UT)/.exec(v);
          if (!m || !m[0]) return -1 - st;
          g.off = m[1] ? (m[1] === '-' ? -1 : 1) * (m[2] * 3600 + (m[3] || 0) * 60 + +(m[4] || 0)) : 0; i += m[0].length; } }
    return i; }
  // The clock fields that stand for the hour, once everything is read.
  function hourOf(g){ if (g.H === undefined) { if (g.k !== undefined) g.H = g.k % 24; else { var h = g.h !== undefined ? g.h % 12 : g.K; if (h !== undefined && g.a !== undefined) g.H = h + 12 * g.a; else if (h !== undefined) g.h12 = h; } } return g; }
  function dateFields(d, tz){ var at = d.getTime(), off = tz ? tz.getOffset(at) / 1000 : -d.getTimezoneOffset() * 60, u = new Date(at + off * 1000);
    return { y: u.getUTCFullYear(), M: u.getUTCMonth() + 1, d: u.getUTCDate(), H: u.getUTCHours(), m: u.getUTCMinutes(), s: u.getUTCSeconds(), n: u.getUTCMilliseconds() * 1e6, off: off, id: tz ? tz.getID() : undefined, at: at }; }
  // Fields to a Date, rolling over what is too large, as a lenient Java calendar does.
  function dateOf(g, tz){ hourOf(g); var H = g.H !== undefined ? g.H : g.h12 || 0, y = g.y === undefined ? 1970 : g.G === 0 ? 1 - g.y : g.y, M = g.D !== undefined ? 1 : g.M === undefined ? 1 : g.M, day = g.D !== undefined ? g.D : g.d === undefined ? 1 : g.d;
    if (g.off === undefined && !tz) { var r = new Date(2000, 0, 1); r.setFullYear(y, M - 1, day); r.setHours(H, g.m || 0, g.s || 0, (g.n || 0) / 1e6); return r; }
    y += Math.floor((M - 1) / 12); M = ((M - 1) % 12 + 12) % 12 + 1;
    var wall = ((epochDay(y, M, 1) + day - 1) * 86400 + H * 3600 + (g.m || 0) * 60 + (g.s || 0)) * 1000 + (g.n || 0) / 1e6;
    return new Date(wall - (g.off !== undefined ? g.off * 1000 : tz.getOffset(wall - tz.getOffset(wall)))); }
  // Whole calendar days are added, so a day in which the clocks change still counts as one.
  function addDays(d, n){ var r = new Date(d.getTime()); r.setDate(r.getDate() + n); return r; }
  function dayNo(d){ return epochDay(d.getFullYear(), d.getMonth() + 1, d.getDate()); }
  // What java.util.Calendar numbers its fields, and the names Groovy's set and copyWith take.
  var CALF = { 1: 0, 2: 1, 5: 2, 11: 3, 12: 4, 13: 5, 14: 6, year: 0, month: 1, date: 2, dayOfMonth: 2, hourOfDay: 3, minute: 4, second: 5 };
  function setFields(d, m){ var f = [d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()];
    entries(m).forEach(function(e){ var i = CALF[e.key]; if (i === undefined) raise('IllegalArgumentException', 'Unknown calendar field: ' + str(e.key)); f[i] = e.value; });
    d.setFullYear(f[0], f[1], f[2]); d.setHours(f[3], f[4], f[5], f[6]); return d; }
  function dateWalk(d, to, f, step){ if (step * (to.getTime() - d.getTime()) < 0) raise('GroovyRuntimeException', 'The argument (' + str(to) + ') to ' + (step > 0 ? 'upto() cannot be earlier' : 'downto() cannot be later') + " than the value (" + str(d) + ") it's called on.");
    for (var x = new Date(d.getTime()); step * (to.getTime() - x.getTime()) >= 0; x = addDays(x, step)) f(x); return null; }
  // GDK methods of Date. runtime-time.js adds the ones that lead to java.time and Calendar.
  var DATE = {
    format: function(o, p, tz){ return D.dfmt(o, p, tz); }, clearTime: function(o){ o.setHours(0, 0, 0, 0); return o; },   // changes the date itself, as in Groovy
    next: function(o){ return addDays(o, 1); }, previous: function(o){ return addDays(o, -1); }, plus: function(o, x){ return D.plus(o, x); }, minus: function(o, x){ return D.minus(o, x); },
    getDateString: function(o){ return D.dfmt(o, 'dd/MM/yyyy'); }, getTimeString: function(o){ return D.dfmt(o, 'HH:mm:ss'); },
    before: function(o, x){ return o.getTime() < (x instanceof Date ? x.getTime() : x); }, after: function(o, x){ return o.getTime() > (x instanceof Date ? x.getTime() : x); },
    toTimestamp: function(o){ return o.getTime(); }, getTime: function(o){ return o.getTime(); },
    set: function(o, m){ setFields(o, m); return null; }, copyWith: function(o, m){ return setFields(new Date(o.getTime()), m); }, updated: function(o, m){ return setFields(new Date(o.getTime()), m); },
    upto: function(o, to, f){ return dateWalk(o, to, f, 1); }, downto: function(o, to, f){ return dateWalk(o, to, f, -1); } };
  // Every collection GDK helper funnels through here. JS Set/Map (Groovy HashSet/HashMap
  // ctors) MUST spread to elements -- the [c] fallback wrapped a whole Set so
  // `names.sort().collect { it.toLowerCase() }` saw the SET as the element.
  function toArr(c){ if (c == null) return []; if (isArr(c)) return c; if (typeof c === 'string') return c.split('');
    if (c instanceof Set) return Array.from(c);
    if (c instanceof Map) { var r = []; c.forEach(function(v,k){ r.push({key: k, value: v}); }); return r; }
    if (isPlain(c)) return entries(c);
    if (typeof c === 'object' && (typeof c.iterator === 'function' || typeof c.hasNext === 'function' || (c.constructor && c.constructor.$gsRec))) return D.iter(c);
    if (typeof c === 'function' && c.$gsEnum) return c.values();
    return [c]; }
  function str(x){ if (x == null) return 'null'; if (typeof x === 'string') return x;
    if (isArr(x)) { if (x.$rg) return rangeStr(x.$rg); return '[' + x.map(str).join(', ') + ']'; }
    if (isPlain(x)) { var ks = keysOf(x); if (!ks.length) return '[:]';
      return '[' + ks.map(function(k){ return str(k) + ':' + str(mget(x, k)); }).join(', ') + ']'; }
    // Groovy prints a Set like a list; String(set) is the useless "[object Set]".
    if (typeof Set !== 'undefined' && x instanceof Set) return '[' + Array.from(x).map(str).join(', ') + ']';
    if (typeof x === 'object' && typeof x.groovyToString === 'function') return x.groovyToString();
    if (typeof x === 'object' && typeof x.$gsBind === 'function' && x.toString === Object.prototype.toString)
      return x.constructor.name + '@' + ((typeof x.hashCode === 'function' ? x.hashCode() : idHash(x)) >>> 0).toString(16);
    return String(x); }
  // Mirrors the emitter's GDK_ROUTED set. The emitter rewrites these to D$.<name> when it
  // can see the call site, but dynamic dispatch (notably list*.foo()) arrives at mc instead,
  // so mc needs the same routing as a last resort before it gives up.
  var GDKN = { each:1, eachWithIndex:1, collect:1, findAll:1, find:1, any:1, every:1, sum:1,
    inject:1, join:1, contains:1, containsKey:1, keySet:1, values:1, size:1, length:1, sort:1,
    unique:1, first:1, last:1, reverse:1, flatten:1, collectMany:1, min:1, max:1, count:1,
    groupBy:1, take:1, drop:1, add:1, addAll:1, putAll:1, remove:1, removeAll:1, clear:1, replaceAll:1,
    tokenize:1, padLeft:1, padRight:1, isNumber:1, toInteger:1, toFloat:1, toDouble:1,
    toBoolean:1, times:1, capitalize:1, uncapitalize:1, indexOf:1, lastIndexOf:1 };
  var VARR = new WeakSet();   // lists written `as Object[]`
  // Rest binding: def (a, *b, c) = xs. A string slices to a string, an iterator stays one.
  function rest(x, i, n){ var after = n - i - 1, r, k, it = x && (typeof x.hasNext === 'function' || lazy(x)) ? x : null;
    if (it && !after) { r = []; for (k = 0; k < i; k++) r.push(it.hasNext ? (it.hasNext() ? it.next() : null) : pull(it, 1)[0]); r.push(it); return r; }
    var a = toArr(x), end = Math.max(i, a.length - after), mid = a.slice(i, end); r = [];
    for (k = 0; k < i; k++) r.push(k < a.length ? a[k] : null);
    r.push(typeof x === 'string' ? mid.join('') : x instanceof Set ? D.asSet(mid) : mid);
    for (k = 0; k < after; k++) r.push(end + k < a.length ? a[end + k] : null); return r; }
  function own1(t, n){ return t && hasOwn.call(t, n); }
  // The rest of the GDK, one table per receiver type. A function gets the receiver, then the arguments.
  function ext(t, o, n, a){ if (!own1(t, n)) return undefined; var v = t[n].apply(null, [o].concat(slice(a || []))); return v === undefined ? null : v; }
  function putPair(m, pr){ if (isArr(pr)) put(m, pr[0], pr[1]); else if (pr instanceof Entry) put(m, pr.key, pr.value);
    else if (pr && typeof pr === 'object') keysOf(pr).forEach(function(k){ put(m, k, mget(pr, k)); }); }
  // A closure of one parameter orders by its value, one of two is a comparator.
  function cmpBy(f, then){ if (f == null) return cmp; if (f.length >= 2) return f;
    return function(x, y){ var a = f(x), b = f(y); return then ? then(a, b) : cmp(a, b); }; }
  function clampN(n, len){ return Math.max(0, Math.min(n, len)); }
  function takeIf(o, f){ return truthy(f(o)) ? o : null; }
  function clampTo(o, a, b){ if (isArr(a)) { b = a[a.length - 1]; a = a[0]; } return cmp(o, a) < 0 ? a : cmp(o, b) > 0 ? b : o; }
  var LIST = {
    chop: function(o){ var r = [], i = 0; slice(arguments, 1).forEach(function(n){ var e = n < 0 ? o.length : i + n; r.push(o.slice(i, e)); i = e; }); return r; },
    interleave: function(o, b, all){ var r = [], n = all ? Math.max(o.length, b.length) : Math.min(o.length, b.length);
      for (var i = 0; i < n; i++) { if (i < o.length) r.push(o[i]); if (i < b.length) r.push(b[i]); } return r; },
    repeat: function(o, n){ return D.multiply(o, n); },
    zip: function(o, b){ b = toArr(b); return o.slice(0, b.length).map(function(v, i){ return [v, b[i]]; }); },
    zipAll: function(o, b, da, db){ var r = []; b = toArr(b); for (var i = 0; i < Math.max(o.length, b.length); i++) r.push([i < o.length ? o[i] : da, i < b.length ? b[i] : db]); return r; },
    injectAll: function(o, s, f){ var a = o; if (f === undefined) { f = s; s = o[0]; a = o.slice(1); } return a.map(function(v){ return s = f(s, v); }); },
    flattenMany: function(o, f){ var r = []; o.forEach(function(v){ var x = f(v); if (x == null) return; if (typeof x === 'object') toArr(x).forEach(function(w){ r.push(w); }); else r.push(x); }); return r; },
    partitionPoint: function(o, f){ var lo = 0, hi = o.length; while (lo < hi) { var m = (lo + hi) >> 1; if (truthy(f(o[m]))) lo = m + 1; else hi = m; } return lo; },
    takeRight: function(o, n){ return o.slice(clampN(o.length - n, o.length)); }, dropRight: function(o, n){ return o.slice(0, clampN(o.length - n, o.length)); },
    inits: function(o){ var r = []; for (var i = o.length; i >= 0; i--) r.push(o.slice(0, i)); return r; },
    tails: function(o){ var r = []; for (var i = 0; i <= o.length; i++) r.push(o.slice(i)); return r; },
    removeIf: function(o, f){ var n = o.length; for (var i = n - 1; i >= 0; i--) if (truthy(f(o[i]))) o.splice(i, 1); return o.length < n; },
    retainAll: function(o, x){ var xs = typeof x === 'function' ? null : toArr(x);
      return LIST.removeIf(o, function(v){ return !(xs ? xs.some(function(w){ return eq(v, w); }) : truthy(x(v))); }); },
    removeElement: function(o, x){ var i = D.indexOf(o, x); if (i >= 0) o.splice(i, 1); return i >= 0; },
    asReversed: function(o){ return o.slice().reverse(); }, reversed: function(o){ return o.slice().reverse(); },
    eachPermutation: function(o, f){ D.bgdk(o, 'permutations', []).forEach(function(p){ f(p); }); return new Iter([]); },
    eachCombination: function(o, f){ D.bgdk(o, 'combinations', []).forEach(function(p){ call1(f, p); }); return null; },
    findIndexValues: function(o, s, f){ if (f === undefined) { f = s; s = 0; } var r = []; o.forEach(function(v, i){ if (i >= s && truthy(f(v))) r.push(i); }); return r; },
    addFirst: function(o, x){ o.unshift(x); }, addLast: function(o, x){ o.push(x); }, offer: function(o, x){ o.push(x); return true; },
    offerLast: function(o, x){ o.push(x); return true; }, offerFirst: function(o, x){ o.unshift(x); return true; },
    poll: function(o){ return o.length ? o.shift() : null; }, pollFirst: function(o){ return o.length ? o.shift() : null; }, pollLast: function(o){ return o.length ? o.pop() : null; },
    peek: function(o){ return o.length ? o[o.$dq === 2 ? o.length - 1 : 0] : null; }, peekFirst: function(o){ return o.length ? o[0] : null; }, peekLast: function(o){ return o.length ? o[o.length - 1] : null; },
    element: function(o){ if (!o.length) throw new (exc('NoSuchElementException'))(); return o[0]; }, empty: function(o){ return o.length === 0; },
    getIndices: function(o){ return D.range(0, o.length, false); }, shuffle: function(o){ var sh = D.bgdk(o, 'shuffled', []); sh.forEach(function(v, i){ o[i] = v; }); },
    by: function(o, n){ return D.bgdk(o, 'step', [n]); }, listIterator: function(o){ return new Iter(o); }, descendingIterator: function(o){ return new Iter(o.slice().reverse()); },
    toListString: function(o){ return str(o); }, union: function(o, x){ return D.bor(o, x); },
    isSorted: function(o, f){ var by = cmpBy(f); for (var i = 1; i < o.length; i++) if (by(o[i - 1], o[i]) > 0) return false; return true; },
    zipWithNext: function(o, f){ return o.slice(1).map(function(v, i){ return f ? f(o[i], v) : [o[i], v]; }); },
    groupConsecutive: function(o, f){ var r = [], k; o.forEach(function(v, i){ var n = f && f.length < 2 ? f(v) : v;
      if (i && (f && f.length >= 2 ? truthy(f(o[i - 1], v)) : eqIn(k, n))) r[r.length - 1].push(v); else r.push([v]); k = n; }); return r; },
    groupByMany: function(o, f, g){ var r = {}; o.forEach(function(v){ toArr(f(v)).forEach(function(k){ (mget(r, k) || put(r, k, [])).push(g ? g(v) : v); }); }); return r; },
    toMutableList: function(o){ return o.slice(); }, toImmutableList: function(o){ return immut(o.slice()); }, toImmutableSet: function(o){ return immut(D.asSet(o)); },
    takeIf: takeIf, ensureCapacity: function(){}, trimToSize: function(){}, search: function(o, x){ var i = D.lastIndexOf(o, x); return i < 0 ? -1 : o.length - i; }
  };
  // java.util.Deque works at the head, java.util.Stack at the tail.
  var DEQ = { push: function(o, x){ if (o.$dq === 1) o.unshift(x); else o.push(x); return o.$dq === 1 ? null : x; },
    pop: function(o){ if (!o.length) throw new (exc('NoSuchElementException'))(); return o.$dq === 1 ? o.shift() : o.pop(); } };
  // A map closure takes (key, value) or the entry; the result keeps the map's own keys.
  function mapOf(es){ var r = {}; es.forEach(function(e){ put(r, e.key, e.value); }); return r; }
  var MAP = {
    groupByMany: function(o, f, g){ var r = {}; entries(o).forEach(function(e){ toArr(f ? f(e.value) : e.value).forEach(function(k){ (mget(r, k) || put(r, k, [])).push(g ? g(e.key) : e.key); }); }); return r; },
    takeIf: takeIf, isSorted: function(o, f){ return LIST.isSorted(entries(o).map(function(e){ return e.value; }), f); },
    collectValues: function(o, f){ return mapOf(entries(o).map(function(e){ return new Entry(e.key, f(e.value)); })); },
    collectKeys: function(o, f){ return mapOf(entries(o).map(function(e){ return new Entry(f(e.key), e.value); })); },
    findResult: function(o, d, f){ if (f === undefined) { f = d; d = null; } var es = entries(o); for (var i = 0; i < es.length; i++) { var r = callE(f, es[i], i); if (r != null) return r; } return d; },
    findResults: function(o, f){ return entries(o).map(function(e, i){ return callE(f, e, i); }).filter(function(r){ return r != null; }); },
    subMap: function(o, ks, d){ var r = {}; toArr(ks).forEach(function(k){ if (D.containsKey(o, k)) put(r, k, mget(o, k)); else if (d !== undefined) put(r, k, d); }); return r; },
    countBy: function(o, f){ var r = {}; entries(o).forEach(function(e, i){ var k = callE(f, e, i); put(r, k, (mget(r, k) || 0) + 1); }); return r; },
    collectEntries: function(o, s, f){ var r = {}; if (isPlain(s)) r = s; else f = s; entries(o).forEach(function(e, i){ putPair(r, f ? callE(f, e, i) : e); }); return r; },
    groupEntriesBy: function(o, f){ var r = {}; entries(o).forEach(function(e, i){ var k = callE(f, e, i); (mget(r, k) || put(r, k, [])).push(e); }); return r; },
    merge: function(o, k, v, f){ var p = mget(o, k), n = p == null ? v : f(p, v); if (n == null) D.remove(o, k); else put(o, k, n); return n; },
    compute: function(o, k, f){ var p = mget(o, k), n = f(k, p === undefined ? null : p); if (n == null) D.remove(o, k); else put(o, k, n); return n; },
    computeIfPresent: function(o, k, f){ return mget(o, k) == null ? null : MAP.compute(o, k, f); },
    replace: function(o, k, v){ if (!D.containsKey(o, k)) return null; var p = mget(o, k); put(o, k, v); return p; },
    forEach: function(o, f){ entries(o).forEach(function(e){ callE(f, e); }); },
    reverseEach: function(o, f){ entries(o).reverse().forEach(function(e){ callE(f, e); }); return o; },
    takeWhile: function(o, f){ var es = entries(o), i = 0; while (i < es.length && truthy(callE(f, es[i]))) i++; return mapOf(es.slice(0, i)); },
    dropWhile: function(o, f){ var es = entries(o), i = 0; while (i < es.length && truthy(callE(f, es[i]))) i++; return mapOf(es.slice(i)); },
    retainAll: function(o, f){ var n = 0; entries(o).forEach(function(e){ if (!truthy(callE(f, e))) { D.remove(o, e.key); n++; } }); return n > 0; },
    intersect: function(o, x){ return mapOf(entries(o).filter(function(e){ return D.containsKey(x, e.key) && eq(mget(x, e.key), e.value); })); },
    toSorted: function(o, f){ return D.sort(o, f); }, iterator: function(o){ return new Iter(entries(o)); }, toMapString: function(o){ return str(o); },
    grep: function(o, f){ return entries(o).filter(function(e){ return D.isCase(f, e); }); },
    firstKey: function(o){ return keysOf(o)[0]; }, lastKey: function(o){ return keysOf(o).pop(); }, firstEntry: function(o){ return entries(o)[0]; }, lastEntry: function(o){ return entries(o).pop(); },
    headMap: function(o, k){ return mapOf(entries(o).filter(function(e){ return cmp(e.key, k) < 0; })); }, tailMap: function(o, k){ return mapOf(entries(o).filter(function(e){ return cmp(e.key, k) >= 0; })); }
  };
  ['collectMany', 'min', 'max'].forEach(function(n){ MAP[n] = function(o, f){ return D[n](o, f); }; });
  function near(o, f){ return Array.from(o).filter(f); }
  var SETX = {
    toList: function(o){ return Array.from(o); }, toSet: function(o){ return D.asSet(o); }, asImmutable: function(o){ return immut(D.clone(o)); }, asUnmodifiable: function(o){ return immut(D.clone(o)); },
    removeIf: function(o, f){ var n = o.size; Array.from(o).forEach(function(v){ if (truthy(f(v))) o.delete(v); }); return o.size < n; },
    retainAll: function(o, x){ var xs = typeof x === 'function' ? null : D.asSet(x); return SETX.removeIf(o, function(v){ return !(xs ? setHas(xs, v) : truthy(x(v))); }); },
    pollFirst: function(o){ var v = Array.from(o)[0]; o.delete(v); return v; }, pollLast: function(o){ var v = Array.from(o).pop(); o.delete(v); return v; },
    lower: function(o, x){ return near(o, function(v){ return cmp(v, x) < 0; }).pop(); }, floor: function(o, x){ return near(o, function(v){ return cmp(v, x) <= 0; }).pop(); },
    higher: function(o, x){ return near(o, function(v){ return cmp(v, x) > 0; })[0]; }, ceiling: function(o, x){ return near(o, function(v){ return cmp(v, x) >= 0; })[0]; },
    headSet: function(o, x){ return new TreeSet(near(o, function(v){ return cmp(v, x) < 0; })); }, tailSet: function(o, x){ return new TreeSet(near(o, function(v){ return cmp(v, x) >= 0; })); },
    descendingSet: function(o){ return new Set(Array.from(o).reverse()); }, equals: function(o, x){ return eq(o, x); }
  };
  function groupsOf(m){ return m ? slice(m).map(function(v){ return v === undefined ? null : v; }) : []; }
  var STR = {
    findGroups: function(o, x){ return groupsOf(re(x).exec(o)); }, findAllGroups: function(o, x){ var g = rxg(x), m, r = []; while ((m = g.exec(o)) !== null) { r.push(groupsOf(m)); if (m[0] === '') g.lastIndex++; } return r; },
    takeIf: takeIf, clamp: clampTo,
    takeAfter: function(o, x){ var i = o.indexOf(x); return i < 0 || x === '' ? '' : o.slice(i + x.length); }, takeBefore: function(o, x){ var i = o.indexOf(x); return i < 0 || x === '' ? '' : o.slice(0, i); },
    takeBetween: function(o, f, t, n){ if (typeof t === 'number' || t === undefined) { n = t; t = f; } for (var i = 0, p = 0; ; i++) { var b = o.indexOf(f, p); if (b < 0) return ''; var e = o.indexOf(t, b + f.length); if (e < 0) return '';
      if (i === (n || 0)) return o.slice(b + f.length, e); p = e + t.length; } },
    takeRight: function(o, n){ return o.slice(clampN(o.length - n, o.length)); }, dropRight: function(o, n){ return o.slice(0, clampN(o.length - n, o.length)); },
    collectReplacements: function(o, f){ return o.split('').map(function(c){ var r = f(c); return r == null ? c : str(r); }).join(''); },
    startsWithAny: function(o){ return slice(arguments, 1).some(function(x){ return o.indexOf(x) === 0; }); }, endsWithAny: function(o){ return slice(arguments, 1).some(function(x){ return o.endsWith(x); }); },
    startsWithIgnoreCase: function(o, x){ return o.toLowerCase().indexOf(x.toLowerCase()) === 0; }, endsWithIgnoreCase: function(o, x){ return o.toLowerCase().endsWith(x.toLowerCase()); },
    containsIgnoreCase: function(o, x){ return o.toLowerCase().indexOf(x.toLowerCase()) !== -1; }, formatted: function(o){ return D.fmt(o, slice(arguments, 1)); },
    lines: function(o){ return D.bgdk(o, 'readLines', []); }, denormalize: function(o){ return o; }, toCharacter: function(o){ return o.charAt(0); }, subSequence: function(o, a, b){ return o.substring(a, b); },
    splitEachLine: function(o, x, f){ var r = null; D.bgdk(o, 'readLines', []).forEach(function(l){ r = call1(f, D.mc(l, 'split', [x])); }); return r; },
    indent: function(o, n){ return D.bgdk(o, 'readLines', []).map(function(l){ return n >= 0 ? ' '.repeat(n) + l : l.slice(Math.min(-n, l.length - l.trimStart().length)); }).join('\n') + '\n'; },
    asBoolean: function(o){ return o.length > 0; }, isCase: function(o, x){ return eq(o, x); }, intern: function(o){ return o; }, contentEquals: function(o, x){ return o === str(x); },
    findIndexOf: function(o, f){ return D.bgdk(o.split(''), 'findIndexOf', [f]); }, grep: function(o, f){ return D.bgdk(o.split(''), 'grep', [f]); }, collectEntries: function(o, f){ return D.bgdk(o.split(''), 'collectEntries', [f]); }
  };
  function setScale(o, n, m){ var p = Math.pow(10, n), v = +(o * p).toPrecision(15), t = Math.trunc(v), s = v < 0 ? -1 : 1, d = +Math.abs(v - t).toPrecision(9);
    var up = m === 'UP' ? d > 0 : m === 'CEILING' ? d > 0 && s > 0 : m === 'FLOOR' ? d > 0 && s < 0 : m === 'DOWN' ? false : m === 'HALF_DOWN' ? d > 0.5 : m === 'HALF_EVEN' ? d > 0.5 || (d === 0.5 && t % 2 !== 0) : d >= 0.5;
    return (t + (up ? s : 0)) / p; }
  var NUM = {
    takeIf: takeIf, clamp: clampTo,
    add: function(o, x){ return D.plus(o, x); }, subtract: function(o, x){ return D.minus(o, x); }, pow: function(o, x){ return Math.pow(o, x); }, gcd: function(o, x){ while (x) { var t = o % x; o = x; x = t; } return Math.abs(o); },
    divide: function(o, x, s, m){ var q = fix(o / x); return typeof s === 'number' ? setScale(q, s, str(m || 'HALF_UP')) : q; }, setScale: function(o, n, m){ return setScale(o, n, str(m == null ? 'HALF_UP' : m)); },
    toPlainString: function(o){ return String(o); }, stripTrailingZeros: function(o){ return o; }, isInfinite: function(o){ return o === Infinity || o === -Infinity; }, isFinite: function(o){ return isFinite(o); },
    asBoolean: function(o){ return o !== 0; }, isCase: function(o, x){ return eq(o, x); }, rightShiftUnsigned: function(o, n){ return o >>> n; }, bitwiseNegate: function(o){ return ~o; }, toBigDecimal: function(o){ return o; },
    intValueExact: function(o){ return o; }, isAtLeast: function(o, x){ return o >= x; }, toDouble: function(o){ return o; }
  };
  function methodsOf(o){ var names = {};
    if (o != null) { Object.getOwnPropertyNames(o).forEach(function(n){ if (typeof o !== 'function' && typeof o[n] === 'function') names[n] = 1; });
      for (var p = Object.getPrototypeOf(o); p && p !== Object.prototype && p !== Function.prototype; p = Object.getPrototypeOf(p))
        Object.getOwnPropertyNames(p).forEach(function(n){ if (n !== 'constructor' && n.indexOf('$gs') !== 0 && typeof o[n] === 'function') names[n] = 1; }); }
    return Object.keys(names).map(function(n){ return { name: n }; }); }
  function props(o){ return Object.keys(o).filter(function(k){ return typeof o[k] !== 'function' && k.charAt(0) !== '$'; }); }
  var OBJ = {
    takeIf: takeIf, clamp: clampTo,
    respondsTo: function(o, n){ return typeof o[n] === 'function' || (o.constructor && typeof o.constructor[n] === 'function') ? [{ name: n }] : []; },
    hasProperty: function(o, n){ var c = D.capitalize(n); return (n in o && typeof o[n] !== 'function') || typeof o['get' + c] === 'function' || typeof o['is' + c] === 'function' ? { name: n } : null; },
    getProperty: function(o, n){ return gp(o, n); }, setProperty: function(o, n, v){ D.pset(o, n, v); }, invokeMethod: function(o, n, a){ return D.mc(o, n, a == null ? [] : isArr(a) ? a : [a]); },
    getProperties: function(o){ return gp(o, 'properties'); }, getMetaClass: function(o){ return D.metaClass(o); }, getClass: function(o){ return D.cls(o); },
    dump: function(o){ return '<' + o.constructor.name + '@' + (idHash(o) >>> 0).toString(16) + props(o).map(function(k){ return ' ' + k + '=' + str(o[k]); }).join('') + '>'; }
  };
  // Static methods Java has and the JavaScript object of the same name does not.
  var STATICS = {
    Math: { floorMod: function(a, b){ return ((a % b) + b) % b; }, floorDiv: function(a, b){ return Math.floor(a / b); }, toRadians: function(x){ return x * Math.PI / 180; }, toDegrees: function(x){ return x * 180 / Math.PI; },
      signum: Math.sign, addExact: function(a, b){ return a + b; }, subtractExact: function(a, b){ return a - b; }, multiplyExact: function(a, b){ return a * b; }, negateExact: function(a){ return -a; }, absExact: Math.abs,
      rint: function(x){ return setScale(x, 0, 'HALF_EVEN'); }, clamp: function(x, a, b){ return Math.min(Math.max(x, a), b); }, fma: function(a, b, c){ return a * b + c; } },
    Map: { of: function(){ var r = {}; for (var i = 0; i < arguments.length; i += 2) put(r, arguments[i], arguments[i + 1]); return immut(r); }, entry: function(k, v){ return new Entry(k, v); },
      ofEntries: function(){ return immut(mapOf(slice(arguments))); }, copyOf: function(m){ return immut(copyMap(m)); } },
    String: { join: function(d, x){ return (arguments.length === 2 && x !== null && typeof x === 'object' ? toArr(x) : slice(arguments, 1)).map(str).join(str(d)); }, copyValueOf: function(x){ return D.newStr(x); } },
    Closure: { identity: function(){ return function(it){ return it; }; } },
    Set: { of: function(){ return immut(D.asSet(slice(arguments))); }, copyOf: function(c){ return immut(D.asSet(c)); } }
  };
  var BOUND = new WeakMap();   // prototype -> [name, method, ...] for bindAll
  var D = {
    truthy: truthy, or: function(a, b){ return truthy(a) ? a : b; }, eq: eq, cmp: cmp, str: str, isPlain: isPlain,
    gp: gp,
    sp: function(o,k){ if (o == null) return null; var v = gp(o,k); return v === undefined ? null : v; },
    // `x.await()` receiver: an object carrying its own await() that returns a Promise is asked
    // for it; a Promise (Promise.all([..]).await()) or plain value is awaited as-is. Checked
    // on `await`, not `then` -- such an object may have a then() of its own.
    aw: function(x){ if (x != null && typeof x.await === 'function') return x.await(); return x; },
    // Groovy shallow clone (`params.clone() << map`).
    // Own clone() wins (gs maps carry one); arrays slice; plain maps shallow-copy.
    clone: function(x){ if (x == null) return null;
      if (isArr(x)) return x.slice();
      if (typeof x === 'object' && typeof x.clone === 'function') return x.clone();
      if (x instanceof TreeSet) return new TreeSet(Array.from(x), x.$cmp);
      if (x instanceof Set) return new Set(x);
      if (x instanceof Date) return new Date(x.getTime());
      if (isPlain(x)) return copyMap(x);
      return x; },
    // Groovy String.capitalize/uncapitalize (no JS equivalent)
    capitalize: function(s){ if (s == null) return s; s = String(s);
      return s.length ? s.charAt(0).toUpperCase() + s.slice(1) : s; },
    uncapitalize: function(s){ if (s == null) return s; s = String(s);
      return s.length ? s.charAt(0).toLowerCase() + s.slice(1) : s; },
    // Date.format(pattern): the pattern letters of java.text.SimpleDateFormat. An object with a format()
    // of its own answers through that, long before this.
    dfmt: function(d, p, tz){ if (d == null) return null; return p == null || d.getTime() !== d.getTime() ? String(d) : dateOut(datePattern(p), dateFields(d, tz)); },
    // Groovy `+`: list+list concat / list+elem append / map+map merge / Set union;
    // numbers & strings fall through to JS + (fast path first):
    // `["all"] + names.sort()` would string-coerce under raw JS +.
    plus: function(a,b){
      if (typeof a === 'number') return typeof b === 'number' ? fix(a + b) : (b === undefined ? a + 'null' : (typeof b === 'object' && b !== null ? a + str(b) : a + b));
      if (opOv(a,'plus')) return a.plus(b);
      // Groovy String + collection uses the value's GROOVY toString: "x" + [a:1] is "x[a:1]"
      // and "x" + [1,null] is "x[1, null]" -- NOT "x[object Object]" and "x1,". str() has
      // always rendered both correctly; it simply never saw them, because this line
      // concatenated first and handed str() a finished string. GString interpolation went
      // through str() directly and was right all along, so the two spellings disagreed:
      // "v:${m}" was correct while "v:" + m was not. Numbers/booleans/null keep the raw JS path so
      // "a" + null stays "anull"; Dates and gs maps fall to str's String(x) tail unchanged.
      if (typeof a === 'string') return a + (b === undefined ? 'null' : ((b === null || typeof b !== 'object') ? b : str(b)));
      // Groovy Date + int = plus N DAYS. Raw JS `+` string-concats a Date.
      if (a instanceof Date) { if (typeof b === 'number') return addDays(a, b); if (b !== null && typeof b === 'object' && typeof b.$addTo === 'function') return b.$addTo(a, 1); }
      if (isArr(a)) return a.concat(isArr(b) ? b : (b instanceof Set ? Array.from(b) : [b]));
      if (a instanceof Set) { var s = new Set(a);
        if (isArr(b) || b instanceof Set) { (isArr(b) ? b : Array.from(b)).forEach(function(v){ setAdd(s, v); }); }
        else { setAdd(s, b); }
        return s; }
      // Groovy Map + Map. Do NOT require isPlain on both sides: a socket-borne grooscript map
      // (gs.toGroovy is redefined by the bundle's own @GsNative, so server responses arrive as
      // REAL gs maps even on a GroovES page) and Vue's $attrs proxy are object-like but NOT plain,
      // so they fell through to the `a + b` below and STRING-CONCATENATED to the 30-char
      // "[object Object][object Object]". Seen on a button component: btnProps became that string,
      // `<q-btn v-bind="btnProps"/>` spread its char indices AND grooscript's ENUMERABLE
      // String.prototype polyfills onto the <button>; `contains` was the one name already
      // present on the element so Vue set it as a PROPERTY, shadowing native Node.contains ->
      // Quasar's ripple MutationObserver called button.contains(canvas) -> TypeError.
      if (a && typeof a === 'object' && b && typeof b === 'object') { if (!keyed) return Object.assign({}, a, b);
        var pm = isPlain(a) ? copyMap(a) : Object.assign({}, a); if (isPlain(b)) entries(b).forEach(function(e){ put(pm, e.key, e.value); }); else Object.assign(pm, b); return pm; }
      return a + b; },
    // Groovy `-`: Date-Date = whole DAYS (raw JS gave millis -- silently wrong),
    // Date-int = minus N days, String-String removes the FIRST occurrence, List-List removes
    // elements, Map-Map drops keys. Numbers keep the raw fast path.
    minus: function(a,b){
      if (typeof a === 'number' && typeof b === 'number') return fix(a - b);
      if (opOv(a,'minus')) return a.minus(b);
      if (a instanceof Date) { if (D.$x) { var hm = D.$x(a, 'minus', [b]); if (hm) return hm.v; }
        return b instanceof Date ? dayNo(a) - dayNo(b) : b !== null && typeof b === 'object' && typeof b.$addTo === 'function' ? b.$addTo(a, -1) : addDays(a, -b); }
      if (typeof a === 'string') return (b == null) ? a : a.replace(String(b), '');
      if (isArr(a)) { var rm = isArr(b) ? b : [b];
        return a.filter(function(v){ return !rm.some(function(w){ return eq(v,w); }); }); }
      // Set difference. Without this a Set fell to the map-key branch below and came
      // back a plain object.
      if (typeof Set !== 'undefined' && a instanceof Set) {
        var rm2 = (isArr(b) || b instanceof Set) ? toArr(b) : [b], s2 = new Set();
        a.forEach(function(v){ if (!rm2.some(function(w){ return eq(v,w); })) s2.add(v); }); return s2; }
      // same non-plain-operand reasoning as plus() above
      if (a && typeof a === 'object' && b && typeof b === 'object') { var r = {};
        keysOf(a).forEach(function(k){ if (!(keyStr(k) in b)) put(r, k, mget(a, k)); }); return r; }
      return a - b; },
    // Groovy `*`: String*int and List*int REPEAT (raw JS gave NaN). Numbers fast-path.
    multiply: function(a,b){
      if (typeof a === 'number' && typeof b === 'number') return fix(a * b);
      if (opOv(a,'multiply')) return a.multiply(b);
      if (typeof a === 'string' && typeof b === 'number') { var s = '';
        for (var i = 0; i < b; i++) s += a; return s; }
      if (isArr(a) && typeof b === 'number') { var r = [];
        for (var i = 0; i < b; i++) r = r.concat(a); return r; }
      return a * b; },
    // Date.parse(pattern, text). JavaScript's own Date.parse ignores a second argument and answers milliseconds.
    dparse: function(p, t, tz){ if (p == null || t == null) return null; var g = {};
      if (dateIn(datePattern(p), String(t), 0, g) < 0) raise('ParseException', 'Unparseable date: "' + t + '"');
      return dateOf(g, tz); },
    // GDK methods Groovy puts on JS BUILT-INS. grooscript shipped these by returning AUGMENTED
    // objects (gs.date() carried format()); GroovES returns the bare built-in, so they live here and
    // are reached from mc AFTER own-method/static/methodMissing -- a receiver with its own
    // next()/format()/step() still wins. Returns undefined when it does not handle (n,o).
    bgdk: function(o, n, a){
      var x = (a && a.length > 0) ? a[0] : undefined;
      var y = (a && a.length > 1) ? a[1] : undefined;
      var z = (a && a.length > 2) ? a[2] : undefined;
      if (n === 'length' && typeof o === 'string' && !(a && a.length)) return o.length;   // reached by list*.length()
      // Cross-type GDK: Groovy puts compareTo/isEmpty on String/Number/Date/List/Map,
      // but the JS built-ins have neither. Reached only AFTER own-method dispatch, so a
      // receiver carrying its own compareTo still wins. Found by sweeping real application code
      // for GDK names the runtime does not implement, not by guessing: a sort with
      // a.startedAt.compareTo(b.startedAt), a guard on opts.isEmpty().
      if (n === 'compareTo' && a && a.length === 1) {
        var ca = (o instanceof Date) ? o.getTime() : o, cb = (x instanceof Date) ? x.getTime() : x;
        if (ca == null || cb == null) return (ca == null && cb == null) ? 0 : (ca == null ? -1 : 1);
        return ca < cb ? -1 : (ca > cb ? 1 : 0); }
      // Groovy Object.with{ } -- works on every receiver, so it sits above the type
      // branches. Very common idiom; it simply calls the closure with the receiver.
      if ((n === 'with' || n === 'tap') && typeof x === 'function') {
        var pd = x.delegate, prs = x.resolveStrategy, wr; x.delegate = o; x.resolveStrategy = 1;
        try { wr = x(o); } finally { x.delegate = pd; x.resolveStrategy = prs; }
        return n === 'tap' ? o : wr; }
      if (n === 'hashCode' && (!a || !a.length)) return D.hash(o);
      if (n === 'inspect' && (!a || !a.length)) return typeof o === 'string' ? "'" + o + "'" : (isArr(o) ? '[' + o.map(function(v){ return D.bgdk(v, 'inspect', []); }).join(', ') + ']' : str(o));
      if (n === 'asType' && a && a.length === 1) return tok(x) === 'List' ? D.asList(o) : tok(x) === 'Set' ? D.asSet(o) : x === String ? str(o) : (x === J.Integer || x === J.Long ? D.asInt(o) : (x === J.Double || x === J.BigDecimal ? D.asNum(o) : (typeof x === 'function' ? D.asType(o, x) : o)));
      if (n === 'getAt' && a && a.length === 1) return D.getAt(o, x);
      if (n === 'putAt' && a && a.length === 2) { o[x] = y; return null; }
      if (n === 'printStackTrace' && o instanceof Error) { if (console.error) console.error(o.stack || String(o)); return null; }
      if (n === 'iterator' && (isArr(o) || typeof o === 'string' || o instanceof Set)) { var ia = toArr(o);
        return new Iter(ia); }
      if (o instanceof RegExp) {
        if (n === 'matcher') return D.matcher(x, o);
        if (n === 'pattern') return o.source;
        if (n === 'split') return D.mc(String(x), 'split', [o]);
        if (n === 'isCase') return D.isCase(o, x);
        if (n === 'asPredicate') return function(v){ return o.test(str(v)); };
        return undefined; }
      if (n === 'is') return o === x;                       // Groovy identity test
      if (typeof o === 'function' && n === 'curry') {       // Closure.curry
        var pre = a.slice();
        return function(){ return o.apply(null, pre.concat(Array.prototype.slice.call(arguments))); }; }
      // Groovy Object.equals(x) is VALUE equality, and JS objects/strings have no equals()
      // at all, so own-method dispatch never intercepts it. Real code does
      // `metaClass.methods.find { it.name.equals('init') }` on its startup path.
      if (n === 'equals' && a && a.length === 1) return D.eq(o, x);
      if (n === 'isEmpty' && (!a || a.length === 0)) {
        if (typeof o === 'string' || Array.isArray(o)) return o.length === 0;
        if (o instanceof Map || o instanceof Set) return o.size === 0;
        if (o && typeof o === 'object') return Object.keys(o).length === 0; }
      if (o instanceof Date) return ext(DATE, o, n, a);
      if (typeof o === 'number') {
        if (n === 'abs') return Math.abs(o);
        if (n === 'intdiv') return Math.trunc(o / x);
        // Groovy Number.round() / round(decimals): part of the Groovy contract, where
        // Math.round(x) is JavaScript's own static and already works.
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
        return ext(NUM, o, n, a);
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
        // Groovy String GDK missing from JS strings.
        if (n === 'isInteger') return /^[+-]?[0-9]+$/.test(o.trim());
        if (n === 'equalsIgnoreCase') return typeof x === 'string' && o.toLowerCase() === x.toLowerCase();
        if (n === 'replaceFirst') return o.replace(re(x), typeof y === 'function' ? repFn(y) : jrep(y));
        if (n === 'toList') return o.split('');
        if (n === 'matches') { return rxFull(x).test(o); }
        if (n === 'eachLine') { var elr = null, el0 = typeof x === 'number' ? x : 0, elf = typeof x === 'number' ? y : x;
          D.bgdk(o, 'readLines', []).forEach(function(ln, li){ elr = elf.length >= 2 ? elf(ln, li + el0) : elf(ln); }); return elr === undefined ? null : elr; }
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
        if (n === 'tr') { var from = trSet(x), to = trSet(y); return o.split('').map(function(ch){ var k = from.indexOf(ch);
          return k === -1 ? ch : to.charAt(Math.min(k, to.length - 1)); }).join(''); }
        if (n === 'eachMatch') { var em = rxg(x), mt;
          while ((mt = em.exec(o)) !== null) { mt.length > 1 && y.length !== 1 ? y.apply(null, slice(mt)) : y(mt.length > 1 ? slice(mt) : mt[0]); if (mt[0] === '') em.lastIndex++; }
          return o; }
        if (n === 'findAll' && y) { var fa = [], fg = rxg(x), fm;
          while ((fm = fg.exec(o)) !== null) { fa.push(fm.length > 1 && y.length !== 1 ? y.apply(null, slice(fm)) : y(fm.length > 1 ? slice(fm) : fm[0])); if (fm[0] === '') fg.lastIndex++; }
          return fa; }
        return ext(STR, o, n, a);
      }
      if (Array.isArray(o)) {
        // Groovy List.removeAt(i) MUTATES the list and returns the removed element;
        // JS Array has no such method.
        if (n === 'removeAt') { var rmv = o.splice(x, 1); return rmv.length ? rmv[0] : null; }
        // ---- Collection GDK the JS Array simply does not have. Every one of these
        // threw "No method X on Array" at runtime on code that transpiled clean. NOTE
        // push/pop deliberately KEEP JS semantics; Groovy's push prepends and pop removes the
        // FIRST element, and flipping them would silently reverse list order in code written
        // against the JavaScript behaviour.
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
        if (n === 'asImmutable' || n === 'asUnmodifiable') return immut(o.slice());
        if (n === 'asList' || n === 'asSynchronized') return o; if (n === 'toArray') return o.slice();
        if (n === 'toSorted') return D.sort(o.slice(), x);
        if (n === 'toUnique') return D.unique(o.slice(), x);
        if (n === 'plus') return D.plus(o, x); if (n === 'minus') return D.minus(o, x); if (n === 'multiply') return D.multiply(o, x);
        if (n === 'average') return x ? D.bgdk(o.map(function(v){ return call1(x, v); }), 'average', []) : o.length ? fix(o.reduce(function(p, q){ return p + q; }, 0) / o.length) : 0;
        if (n === 'shuffled') { var sh = o.slice(); for (var si2 = sh.length - 1; si2 > 0; si2--) { var sj = Math.floor(Math.random() * (si2 + 1)), st2 = sh[si2]; sh[si2] = sh[sj]; sh[sj] = st2; } return sh; }
        if (n === 'findResults') { var fr = []; o.forEach(function(v, i){ var r = call1(x, v, i); if (r !== null && r !== undefined) fr.push(r); }); return fr; }
        if (n === 'collectNested') return o.map(function rec(v){ return isArr(v) ? v.map(rec) : x(v); });
        if (n === 'permutations') { var pr = []; (function pm(rest, acc){ if (!rest.length) { pr.push(acc); return; }
          rest.forEach(function(v, i){ pm(rest.slice(0, i).concat(rest.slice(i + 1)), acc.concat([v])); }); })(o, []); return pr; }
        if (n === 'subsequences') { var ss = []; for (var m2 = 1; m2 < (1 << o.length); m2++) ss.push(o.filter(function(v, i){ return m2 & (1 << i); })); return ss; }
        if (n === 'combinations') return o.reduce(function(acc, v){ var vs = isArr(v) ? v : [v], out = [];
          vs.forEach(function(w){ acc.forEach(function(p){ out.push(p.concat([w])); }); }); return out; }, [[]]);
        if (n === 'eachWithIndex') { o.forEach(function(v, i){ x(v, i); }); return o; }
        if (n === 'withCollectedKeys' || n === 'withCollectedValues') return newMap2(o.map(function(v){ return n === 'withCollectedKeys' ? [call1(x, v), v] : [v, call1(x, v)]; }));
        if (n === 'withDefault' || n === 'withLazyDefault' || n === 'withEagerDefault') return o;
        if (n === 'reverseEach') { for (var ri = o.length - 1; ri >= 0; ri--) x(o[ri]); return o; }
        if (n === 'transpose') { var tr = [], cols = o.length ? o[0].length : 0;
          for (var ci = 0; ci < cols; ci++) tr.push(o.map(function(row){ return row[ci]; })); return tr; }
        if (n === 'findIndexOf') { for (var fi = 0; fi < o.length; fi++) if (D.truthy(x(o[fi]))) return fi; return -1; }
        if (n === 'findLastIndexOf') { for (var li = o.length - 1; li >= 0; li--) if (D.truthy(x(o[li]))) return li; return -1; }
        if (n === 'findResult') { for (var qi = 0; qi < o.length; qi++) {
          var qr = x(o[qi]); if (qr !== null && qr !== undefined && qr !== false) return qr; } return null; }
        if (n === 'grep') return o.filter(a && a.length ? function(v){ return D.isCase(x, v); } : truthy);
        if (n === 'split' && typeof x === 'function') { var yes = [], no = [];
          o.forEach(function(v){ (D.truthy(x(v)) ? yes : no).push(v); }); return [yes, no]; }
        if (n === 'countBy') { var cb = {}; o.forEach(function(v){ var k = call1(x, v); put(cb, k, (mget(cb, k) || 0) + 1); }); return cb; }
        if (n === 'collectEntries') { var ce = isPlain(x) ? x : {}, cef = isPlain(x) ? y : x;
          o.forEach(function(v, i){ putPair(ce, cef ? call1(cef, v, i) : v); }); return ce; }
        if (n === 'containsAll') return (x || []).every(function(w){
          return o.some(function(v){ return D.eq(v, w); }); });
        if (n === 'withIndex') return o.map(function(v,i){ return [v, i + (x || 0)]; });
        if (n === 'indexed') { var ix = {}; o.forEach(function(v,i){ put(ix, i + (x || 0), v); }); return ix; }
        return ext(LIST, o, n, a);
      }
      // ---- Map GDK. A plain object has none of these as own methods, so dispatch reaches
      // here safely; a gs map or any receiver carrying its own get/put still wins.
      if (isPlain(o)) {
        if (n === 'get') { var gv = mget(o, x); if (gv === undefined && y !== undefined) return put(o, x, y);   // get(key, default) also stores it
          if (gv === undefined && o.$dflt) gv = put(o, x, o.$dflt(x)); return gv === undefined ? null : gv; }
        if (n === 'put') { var pv = mget(o, x); put(o, x, y); return pv === undefined ? null : pv; }
        if (n === 'containsValue') return Object.keys(o).some(function(k){ return D.eq(o[k], x); });
        if (n === 'getOrDefault') return D.containsKey(o, x) ? mget(o, x) : y;
        if (n === 'withDefault') { Object.defineProperty(o, '$dflt', { value: x, configurable: true }); return o; }
        if (n === 'putIfAbsent') { var pa = mget(o, x); if (pa == null) { put(o, x, y); return null; } return pa; }
        if (n === 'computeIfAbsent') { if (mget(o, x) == null) put(o, x, y(x)); return mget(o, x); }
        if (n === 'plus') return D.plus(o, x); if (n === 'minus') return D.minus(o, x);
        if (n === 'asImmutable' || n === 'asUnmodifiable') return immut(copyMap(o)); if (n === 'asSynchronized') return o;
        if (n === 'entrySet') return entries(o);
        return ext(MAP, o, n, a);
      }
      if (typeof o === 'object' && typeof o.$gsBind === 'function') return ext(OBJ, o, n, a);
      return undefined; },
    // gs.fs parity -- resolve a bare name unknown at compile time inside an instance
    // method: dynamic this (Vue proxy data: `if (showDetails)`) -> owner instance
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
      if (v === undefined && c && (n === 'owner' || n === 'thisObject')) return own;
      return v === undefined ? null : v; },
    // A write goes through setProperty, then a setter (o.x = v IS o.setX(v)), then
    // propertyMissing(name, value) when the object has no such property; else it is stored.
    pset: function(o,p,v){ if (o == null) return v;
      if (typeof o === 'object' && !isArr(o) && !isPlain(o)) {
        if (o.$ro && o.$ro.indexOf(p) !== -1) throw new (exc('ReadOnlyPropertyException'))('Cannot set readonly property: ' + p + ' for class: ' + o.constructor.name);
        if (typeof o.setProperty === 'function') { o.setProperty(p, v); return v; }
        if (typeof p === 'string' && p.length > 0) {
          var sf = o[setterOf(p)];
          if (typeof sf === 'function') { sf.call(o, v); return v; }
          var pm = o.propertyMissing;
          if (typeof pm === 'function' && (pm.$max || pm.length) >= 2 && !(p in o)) { pm.call(o, p, v); return v; } } }
      if (IMM !== null) chk(o);
      if (keyed && isPlain(o)) return put(o, p, v);
      o[p] = v; return v; },
    // new Foo(a: 1): each named value goes through its setter when the class has one.
    init: function(o, m){ keysOf(m).forEach(function(k){ var sf = o['set' + D.capitalize(k)];
      if (typeof sf === 'function') sf.call(o, m[k]); else o[k] = m[k]; }); return o; },
    mc: function(o,n,a){ if (o == null) return null;
      // An object of an emitted class with a method of that name: nothing below would decide otherwise.
      if (typeof o === 'object' && typeof o.$gsBind === 'function' && !D.$x && (IMM === null || !MUT[n])) { var f0 = o[n]; if (typeof f0 === 'function') return f0.apply(o, a); }
      // Groovy Date.parse(pattern, text). `Date` is NOT a ClassExpression at CONVERSION phase,
      // so this arrives as D$.mc(Date,'parse',[...]) -- and JS Date.parse IS a real function,
      // so own-method-first below would take it and silently ignore the 2nd arg (-> NaN).
      // Must be intercepted BEFORE that branch.
      if (o === Date && n === 'parse' && a && a.length >= 2) return D.dparse(a[0], a[1], a[2]);
      if (o === String && a && a.length) {
        if (n === 'format') { if (a[0] !== null && typeof a[0] === 'object' && a[0].$tag) a = a.slice(1); return D.fmt(a[0], a.slice(1)); }   // a Locale may come first
        if (n === 'valueOf') return str(a[0]);
        if (n === 'join') return toArr(a.length === 2 && typeof a[1] === 'object' ? a[1] : a.slice(1)).map(str).join(a[0]); }
      // Same trap as Date.parse: these EXIST on JS strings, so own-method-first would take
      // them, but Groovy means something different. String.replace(a,b) replaces EVERY
      // occurrence (JS replaces only the first -- 'aXbXc'.replace('X','-') was silently
      // 'a-bXc'), and String.split(re,limit) keeps the remainder in the last field the way
      // Java does (JS truncates -- 'a:b:c'.split(':',2) was ['a','b'], losing ':c').
      // Groovy closure.call(args) vs JS Function.prototype.call(thisArg, args): own-method
      // dispatch would hand arg 0 to `this` and leave the parameter undefined, so
      // f.call(4) on { x -> x*2 } quietly returned NaN instead of 8.
      // Two INCOMPATIBLE idioms share this spelling. Groovy closure.call(x) passes x as an
      // ARGUMENT; JS Function.prototype.call(x) passes x as `this`, which is what the Vue
      // dynamic-this hook pattern relies on (hook.call(proxy), see dyn_this_hook). Arity
      // decides: a closure that declares no parameters cannot be meaning "pass an argument",
      // so a lone object argument binds `this`; anything else passes arguments, which fixes
      // { x -> x*2 }.call(4) quietly returning NaN.
      if (typeof o === 'function' && (n === 'call' || n === 'doCall')) {
        if (o.length === 0 && a && a.length === 1 && a[0] !== null && typeof a[0] === 'object')
          return o.apply(a[0], []);
        return o.apply(null, a || []); }
      if (typeof o === 'string' && a) {
        if (n === 'replace' && a.length === 2 && typeof a[0] === 'string') return o.split(a[0]).join(a[1]);
        // split(sep, limit) keeps the remainder in the LAST field the way Java does; plain
        // JS truncates and loses it ('a:b:c'.split(':',2) was ['a','b'], dropping ':c').
        // The separator stays LITERAL, deliberately: real Groovy treats it as a regex, but
        // existing code calls .split('.'), .split('|') and .split('?') expecting literal
        // delimiters, and regex semantics would return garbage for all of them. Pass a real
        // pattern (~/.../) when you want regex splitting.
        // Groovy's split takes a REGEX and drops trailing empty fields. A string separator is
        // read as a regex only when it is written like one -- an escape, a character class, a
        // group, a quantified character or an alternation. Anything else ('.', '|', '. ') is
        // literal: as a regex it would split on every character, which no caller means.
        if (n === 'split' && (!a || !a.length)) { var tr = o.trim(); return tr ? tr.split(/\s+/) : []; }
        if (n === 'split' && a.length >= 1 && (typeof a[0] === 'string' || a[0] instanceof RegExp)) {
          var sep = a[0], lim = a.length === 2 && typeof a[1] === 'number' ? a[1] : 0;
          var lit = typeof sep === 'string' && !/\\|\[|\(|[^|+*.?^$][+*?]|[^|]\|[^|]/.test(sep);
          var rx = lit ? null : re(sep);
          var parts = (sep === '') ? o.split('') : (lit ? o.split(sep) : o.split(rx));
          if (lim > 0 && parts.length > lim) {
            if (lit) { var keep = parts.slice(0, lim - 1); keep.push(parts.slice(lim - 1).join(sep)); return keep; }
            var out = [], rest = o, mm, gx = new RegExp(rx.source, rx.flags.replace('g', ''));
            while (out.length < lim - 1 && (mm = gx.exec(rest)) !== null && mm[0] !== '') { out.push(rest.slice(0, mm.index)); rest = rest.slice(mm.index + mm[0].length); }
            out.push(rest); return out; }
          if (lim === 0) while (parts.length > 1 && parts[parts.length - 1] === '') parts.pop();
          return parts; }
      }
      if (D.$x) { var hx = D.$x(o, n, a || []); if (hx) return hx.v; }   // categories and metaClass additions
      if (typeof o === 'function') { var cr = D.cgdk(o, n, a || []); if (cr !== undefined) return cr.v; }
      if (IMM !== null && MUT[n]) chk(o);
      // Names both a JavaScript collection and the GDK have, with different meanings.
      if (isArr(o)) { if (n === 'with' || n === 'toSorted') return D.bgdk(o, n, a);
        if (o.$dq && DEQ[n]) return DEQ[n](o, a && a[0]); }
      else if (o instanceof Set && a && a.length === 1 && (n === 'add' || n === 'contains')) return n === 'add' ? setAdd(o, a[0]) : setHas(o, a[0]);
      var f = o[n]; if (typeof f === 'function') return f.apply(o, a);
      if (typeof o === 'function' || o === Math) { var sk = o === Math ? 'Math' : tok(o), st = sk && own1(STATICS, sk) ? STATICS[sk] : null; if (st && own1(st, n)) return st[n].apply(null, a); }
      // with and tap are Object's own, so a methodMissing never sees them
      if ((n === 'with' || n === 'tap') && typeof o.$gsBind === 'function') return D.bgdk(o, n, a);
      // a record's accessor x() is its component x
      if ((!a || !a.length) && typeof o === 'object' && o.constructor && o.constructor.$gsRec && o.constructor.$gsRec.indexOf(n) !== -1) return o[n];
      if (typeof o === 'object' && !isArr(o) && !isPlain(o) && o.constructor && !FN_BUILTINS[n] && typeof o.constructor[n] === 'function') {
        return o.constructor[n].apply(o.constructor, a);   // instance -> static (Groovy semantics)
      }
      if (typeof o.methodMissing === 'function') { var r = o.methodMissing(n, a);
        return (r === undefined || r === null) ? o : r; }  // gs parity: proxies chain
      if (typeof o.getProperty === 'function') { var g = o.getProperty(n); if (typeof g === 'function') return g.apply(o, a); }
      if (n === 'clone' && (!a || a.length === 0)) return D.clone(o);  // dynamic-dispatch GDK clone
      var bg = D.bgdk(o, n, a); if (bg !== undefined) return bg;   // GDK on JS built-ins
      if (GDKN[n] && typeof D[n] === 'function') return D[n].apply(null, [o].concat(a || []));
      // Groovy bean accessors: every property also answers getFoo()/isFoo(), and
      // setFoo(v) writes it. Groovy synthesises those; GroovES emits a plain field, so
      // `bean.isData()` threw on code that transpiled clean. gp() already does the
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
      // A JS Set reaches the collection GDK as an array: `new HashSet().toList()`
      // threw. Mutators (add/delete) are native and were taken above, so only reads land here.
      if (typeof Set !== 'undefined' && o instanceof Set) { if (own1(SETX, n)) return SETX[n](o, a && a[0], a && a[1]);
        var sr = D.mc(Array.from(o), n, a);
        return (isArr(sr) && (n === 'intersect' || n === 'grep' || n === 'plus' || n === 'minus')) ? new Set(sr) : sr; }
      // an Iterable answers the collection GDK through its iterator
      if (typeof o === 'object' && (typeof o.iterator === 'function' || typeof o.hasNext === 'function') && n !== 'iterator') return D.mc(D.iter(o), n, a);
      // an inner class reaches the methods of the instance that created it
      if (typeof o === 'object' && o.$outer != null) return D.mc(o.$outer, n, a);
      // a closure standing in for a single-method interface: any other name calls it
      if (typeof o === 'function' && !isClass(o) && !tok(o)) return o.apply(null, a || []);
      var mme = new TypeError('No method ' + n + ' on ' + (o && o.constructor ? o.constructor.name : typeof o));
      mme.method = n; mme.arguments = a; throw mme; },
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
      // the default methods of java.util.function.* and Comparator
      if (n === 'apply' && !isClass(o) && a.length >= 2 && !(a[0] == null || typeof a[0] === 'object') && !isArr(a[1])) return { v: o.apply(null, a) };
      if (isClass(o)) return undefined;
      if (n === 'negate' && !a.length) return { v: function(){ return !truthy(o.apply(null, arguments)); } };
      if ((n === 'and' || n === 'or') && typeof a[0] === 'function') return { v: function(){ var t = truthy(o.apply(null, arguments)); return n === 'and' ? t && truthy(a[0].apply(null, arguments)) : t || truthy(a[0].apply(null, arguments)); } };
      if (n === 'reversed' && !a.length) return { v: function(x, y){ return cmpBy(o)(y, x); } };
      if (n.indexOf('thenComparing') === 0) return { v: function(x, y){ return cmpBy(o)(x, y) || cmpBy(a[0], a[1])(x, y); } };
      return undefined; },
    // Groovy subscript: NEGATIVE indices count from the end ('hello'[-1] is 'o',
    // [1,2,3][-1] is 3) and an index LIST gathers ([1,2,3,4][[0,2]] is [1, 3]). Raw JS
    // c[-1] is undefined, so both were silently wrong rather than loud.
    // `as List` coercion: a string explodes to characters, a Set/array copies.
    // String.format / sprintf subset: %s %d %f %x %% with - 0 width and .precision.
    // Covers the conversions that actually appear in app code; anything else is left as
    // written rather than guessed at.
    fmt: function(f, args){ var i = 0;
      return String(f).replace(/%(?:([0-9]+)\$)?([-#+ 0,(]*)([0-9]+)?(?:\.([0-9]+))?([sSdfeExXobBcCn%])/g,
        function(m, idx, flags, width, prec, conv){
          if (conv === '%') return '%';
          if (conv === 'n') return '\n';
          var left = flags.indexOf('-') !== -1, zero = flags.indexOf('0') !== -1, v = args[idx ? idx - 1 : i++], t, sign = '';
          if (conv === 'd' || conv === 'f' || conv === 'e' || conv === 'E') { var q = Number(v), num = Math.abs(q);
            if (conv === 'd') t = String(Math.round(num));
            else if (conv === 'f') { var pr = prec == null ? 6 : Number(prec); t = (pr < 15 ? setScale(num, pr, 'HALF_UP') : num).toFixed(pr); }
            else t = num.toExponential(prec == null ? 6 : Number(prec)).replace(/e([+-])(\d)$/, 'e$10$2');
            if (flags.indexOf(',') !== -1) t = t.replace(/^\d+/, function(d){ return d.replace(/\B(?=(\d{3})+$)/g, ','); });
            sign = q < 0 ? '-' : flags.indexOf('+') !== -1 ? '+' : flags.indexOf(' ') !== -1 ? ' ' : ''; }
          else if (conv === 'x' || conv === 'X') t = (Number(v) < 0 ? Number(v) >>> 0 : Number(v)).toString(16);
          else if (conv === 'o') t = Number(v).toString(8);
          else if (conv === 'b' || conv === 'B') t = v == null ? 'false' : typeof v === 'boolean' ? String(v) : 'true';
          else if (conv === 'c' || conv === 'C') t = typeof v === 'number' ? String.fromCharCode(v) : str(v);
          else { t = str(v); if (prec != null) t = t.slice(0, Number(prec)); }
          if (conv === 'S' || conv === 'X' || conv === 'E' || conv === 'B' || conv === 'C') t = t.toUpperCase();
          var w = width ? Number(width) : 0;
          if (zero && !left) while (t.length + sign.length < w) t = '0' + t;
          t = sign + t;
          while (t.length < w) t = left ? t + ' ' : ' ' + t;
          return t; }); },
    asList: function(c){ if (c == null) return [];
      if (typeof c === 'string') return c.split('');
      if (isArr(c)) return c.slice();
      return toArr(c).slice(); },
    // new ArrayList(x): a number is a capacity, anything else the elements.
    newList: function(x){ return typeof x === 'number' ? [] : D.asList(x); },
    asSet: function(c){ if (c == null || typeof c === 'number') return new Set(); var s = new Set(); toArr(c).forEach(function(v){ setAdd(s, v); }); return s; },
    treeSet: function(x, c){ return typeof x === 'function' ? new TreeSet([], cmpBy(x)) : new TreeSet(x == null ? [] : toArr(x), c && cmpBy(c)); },
    // A map literal with computed keys: key, value, key, value ...
    kmap: function(){ var r = {}; for (var i = 0; i < arguments.length; i += 2) put(r, arguments[i], arguments[i + 1]); return r; },
    newMap: function(m){ return m == null || typeof m !== 'object' ? {} : isPlain(m) ? copyMap(m) : Object.assign({}, m); },
    sortedMap: function(x){ var r = isPlain(x) ? copyMap(x) : {}; keyTable(r).$cmp = typeof x === 'function' ? cmpBy(x) : cmp; return r; },
    deque: function(xs, kind){ Object.defineProperty(xs, '$dq', { value: kind }); return xs; },
    // new String(chars) and new String(bytes)
    newStr: function(x){ if (!isArr(x)) return x === undefined ? '' : D.asStr(x);
      return typeof x[0] === 'number' ? decodeURIComponent(x.map(function(b){ return '%' + ('0' + (b & 255).toString(16)).slice(-2); }).join('')) : x.join(''); },
    arity: function(f, n){ f.$max = n; return f; },
    // The value of a varargs parameter: one array given for it IS it.
    va: function(b){ return b.length === 1 && isArr(b[0]) ? b[0] : b; }, va1: function(b){ return b.length === 1 && b[0] != null && VARR.has(b[0]) ? b[0] : b; },
    asArr: function(x){ var r = D.asList(x); VARR.add(r); return r; },
    next: function(v){ return typeof v === 'number' ? v + 1 : D.mc(v, 'next', []); },
    prev: function(v){ return typeof v === 'number' ? v - 1 : D.mc(v, 'previous', []); },
    // o[k] = v: a negative index counts from the end of a list, and a class may define putAt.
    putAt: function(o,k,v){ if (o == null) throw new TypeError('Cannot set ' + k + ' on null');
      if (IMM !== null) chk(o);
      if (o instanceof Date && DATE.putAt && typeof k === 'number') { DATE.putAt(o, k, v); return v; }
      if (isArr(o)) { if (typeof k === 'number') { if (k < 0) k += o.length; while (o.length < k) o.push(null); } o[k] = v; return v; }
      if (isPlain(o)) return put(o, k, v);
      if (opOv(o,'putAt')) { o.putAt(k, v); return v; }
      if (typeof k === 'string' && typeof o.$gsBind === 'function') return D.pset(o, k, v);
      o[k] = v; return v; },
    getAt: function(c,i){ if (c == null) return null;
      if (opOv(c,'getAt')) return c.getAt(i);
      if (c instanceof Date && DATE.getAt) return DATE.getAt(c, i);
      if (isArr(i) && (isArr(c) || typeof c === 'string')) return i.map(function(j){ return D.getAt(c, j); });
      if (typeof i === 'number') {
        if (typeof c === 'string') { var si = i < 0 ? c.length + i : i; return c.charAt(si); }
        if (isArr(c)) { var ai = i < 0 ? c.length + i : i; var av = c[ai]; return av === undefined ? null : av; }
      }
      if (typeof c === 'object' && typeof i === 'string' && typeof c.$gsBind === 'function') { var pv = gp(c, i); return pv === undefined ? null : pv; }
      var v = mget(c, i); if (v === undefined && c.$dflt && isPlain(c)) v = put(c, i, c.$dflt(i));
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
    // directly yielded just ['a'].
    // The result is an array tagged as a range ($rg: from, to, open-left, open-right), which
    // is what lets it print as 1..4 and answer .from / .to.
    range: function(a,b,incl,exl){ var r = [], k;
      if (typeof a === 'string' && typeof b === 'string' && a.length === 1 && b.length === 1) {
        var ca = a.charCodeAt(0), cb = b.charCodeAt(0);
        if (ca <= cb) { for (k = ca; incl ? k <= cb : k < cb; k++) r.push(String.fromCharCode(k)); }
        else { for (k = ca; incl ? k >= cb : k > cb; k--) r.push(String.fromCharCode(k)); }
      } else if (a !== null && typeof a === 'object') {   // enum constants, dates, anything with next() and compareTo()
        var up = cmp(a, b) <= 0; k = a; for (var gd = 0; gd < 100000; gd++) { var kc = cmp(k, b); if (up ? kc > 0 : kc < 0) break;
          if (kc === 0) { if (incl) r.push(k); break; } r.push(k); k = up ? D.next(k) : D.prev(k); } } else if (a <= b) { for (k = a; incl ? k <= b : k < b; k++) r.push(k); }
      else { for (k = a; incl ? k >= b : k > b; k--) r.push(k); }
      if (exl && r.length) r.shift();
      Object.defineProperty(r, '$rg', { value: [a, b, !!exl, !incl] });
      return r; },
    iter: function(c){ if (c == null) return []; if (isArr(c)) return c;
      if (typeof c === 'string') return c.split('');
      if (lazy(c)) return c;   // a generator is walked as it runs
      if (isPlain(c)) return entries(c);
      // Iterable: iterator() answering hasNext()/next() the Java way, or next() the JavaScript way.
      if (typeof c === 'function' && c.$gsEnum) return c.values();
      if (typeof c.hasNext === 'function') return drain(c);
      if (typeof c.iterator === 'function') { var it = c.iterator(), r0 = [], st;
        if (isArr(it)) return it;
        if (typeof it.hasNext === 'function') return drain(it);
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
      if (c instanceof RegExp) return v != null && rxFull(c).test(str(v));
      var ct = tok(c); if (ct) return D.isa(v, ct);
      if (typeof c === 'function') return isClass(c) ? v instanceof c : truthy(c(v));
      if (isArr(c)) return c.some(function(w){ return eq(w, v); });
      if (c instanceof Set) return setHas(c, v);
      if (typeof c === 'object' && !isPlain(c) && typeof c.isCase === 'function') return truthy(c.isCase(v));
      if (isPlain(c)) return truthy(c[v]);
      return eq(c, v); },
    exc: exc, J: J, $v: 4,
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
      if (isArr(x) && !C.$gsEnum) return new (Function.prototype.bind.apply(C, [null].concat(x)))();
      if (isPlain(x)) return D.make ? D.make(C, x) : D.init(new C(), x);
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
        if (d != null && cs[i].resolveStrategy === 1 && (isPlain(d) || dgHas(d, n) || typeof d['set' + D.capitalize(n)] === 'function')) { D.pset(d, n, v); return v; } }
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
    // the same for a constant
    simv: function(n, v, types){ if (v !== undefined) return v; for (var i = 0; i < types.length; i++) if (types[i] != null && types[i][n] !== undefined) return types[i][n];
      throw new ReferenceError(n + ' is not defined'); },
    inner: function(outer, mk){ var prev = D.$o; D.$o = outer; try { return mk(); } finally { D.$o = prev; } },
    takeOuter: function(){ var o = D.$o; D.$o = null; return o === undefined ? null : o; },
    // A record: value equality, the canonical toString, and its components as a list or a map.
    // An accessor x() cannot be a second property named x, so D.mc answers it from the field.
    record: function(C, comps){ C.$gsRec = comps; var P = C.prototype; Object.defineProperty(P, '$ro', { value: comps });
      function def(n, f){ if (!hasOwn.call(P, n)) Object.defineProperty(P, n, { value: f, writable: true, configurable: true }); }
      def('toString', function(){ var o = this; return C.name + '[' + comps.map(function(k){ return k + '=' + str(o[k]); }).join(', ') + ']'; });
      def('equals', function(x){ var o = this; return x instanceof C && comps.every(function(k){ return eq(o[k], x[k]); }); });
      def('hashCode', function(){ var o = this; return comps.reduce(function(h, k){ return (Math.imul(31, h) + D.hash(o[k])) | 0; }, 0); });
      def('copyWith', function(m){ var o = this; return new (Function.prototype.bind.apply(C, [null].concat(comps.map(function(k){ return hasOwn.call(m, k) ? m[k] : o[k]; }))))(); });
      def('toList', function(){ var o = this; return comps.map(function(k){ return o[k]; }); });
      def('toMap', function(){ var o = this, m = {}; comps.forEach(function(k){ m[k] = o[k]; }); return m; });
      def('getAt', function(i){ return this[comps[i]]; });
      def('size', function(){ return comps.length; });
      return C; },
    // hashCode(), with Java's own numbers for null, booleans, whole numbers, strings, lists, sets and maps.
    hash: function(x){ var h = 0, i; if (x == null) return 0; if (typeof x === 'boolean') return x ? 1231 : 1237;
      if (typeof x === 'number' && Math.floor(x) === x) return x | 0;
      if (isArr(x)) return x.reduce(function(p, v){ return (Math.imul(31, p) + D.hash(v)) | 0; }, 1);
      if (x instanceof Set) { x.forEach(function(v){ h = (h + D.hash(v)) | 0; }); return h; }
      if (isPlain(x)) { entries(x).forEach(function(e){ h = (h + (D.hash(e.key) ^ D.hash(e.value))) | 0; }); return h; }
      if (typeof x === 'object' && typeof x.hashCode === 'function') return x.hashCode();
      if (typeof x === 'object' && typeof x.$gsBind === 'function' || typeof x === 'function') return idHash(x);
      var s = str(x); for (i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0; return h; },
    rest: rest,
    // x += y where a class in the program defines plusAssign(): that method changes x in place.
    opa: function(n, f, a, b){ if (a !== null && typeof a === 'object' && typeof a[n] === 'function') { a[n](b); return a; } return f(a, b); },
    // A local holding an object, called like a function: closure(x), or obj.call(x).
    callIt: function(f, a){ return typeof f === 'function' ? f.apply(null, a) : D.mc(f, 'call', a); },
    // what `xs*.name` walks: a map gives its entries, anything else what iterating it gives
    each$: function(x){ return x == null ? [] : isArr(x) ? x : Array.from(D.iter(x)); },
    re: re, matches: function(s, p){ return s != null && rxFull(p).test(str(s)); },
    // `text =~ pattern`: every match, as Groovy's Matcher indexes them -- matcher[0] is the
    // whole match when the pattern has no groups, else [whole, group1, ...]. Empty when nothing matched.
    // It also steps like java.util.regex.Matcher: each find() moves to the next match, and group(),
    // start() and end() speak of the one it stopped at.
    matcher: function(s, p){ var q = re(p), out = [], all = [], g = rxg(q), m, t = str(s);
      if (s != null) while ((m = g.exec(t)) !== null) { all.push(m); m = slice(m).map(function(v){ return v === undefined ? null : v; });
        out.push(m.length > 1 ? m : m[0]); if (m[0] === '') g.lastIndex++; }
      var whole = s != null ? rxFull(q).exec(t) : null, at = -1, matched = false;
      function hid(n, v){ Object.defineProperty(out, n, { value: v }); }
      function cur(){ return at >= 0 ? all[at] || null : (whole || all[0] || null); }
      function groups(){ return new RegExp(q.source + '|', q.flags.replace('g', '')).exec('').length - 1; }
      hid('$m', true); hid('matches', function(){ matched = true; return !!whole; });
      hid('find', function(){ if (at < all.length) at++; return at < all.length; }); hid('reset', function(){ at = -1; return out; });
      hid('lookingAt', function(){ return all.length > 0 && all[0].index === 0; });
      hid('group', function(i){ var f = cur(), v = f && (typeof i === 'string' ? f.groups && f.groups[i] : f[i || 0]); return v === undefined || v === null ? null : v; });
      hid('start', function(){ var f = cur(); return f ? f.index : -1; }); hid('end', function(){ var f = cur(); return f ? f.index + f[0].length : -1; });
      hid('groupCount', groups); hid('hasGroup', function(){ return groups() > 0; });
      hid('getCount', function(){ return out.length; });
      hid('replaceAll', function(x){ return D.replaceAll(t, q, x); }); hid('replaceFirst', function(x){ return D.bgdk(t, 'replaceFirst', [q, x]); });
      return out; },
    leftShift: function(l,r){ if (typeof l === 'number') return l << r;
      if (typeof l === 'function' && typeof r === 'function') return function(){ return l(r.apply(this, arguments)); };
      if (opOv(l,'leftShift')) return l.leftShift(r);
      if (IMM !== null) chk(l);
      if (isArr(l)) { l.push(r); return l; }
      if (l instanceof Set) { setAdd(l, r); return l; }
      if (typeof l === 'string') return l + r; if (l && typeof l === 'object') { if (isPlain(l) && (r instanceof Entry || isPlain(r))) putPair(l, r); else Object.assign(l,r); return l; } return l; },
    isIn: function(x,c){ if (c == null) return false; if (isArr(c)) return c.some(function(v){ return eq(v,x); });
      if (c instanceof RegExp || typeof c === 'function' || tok(c) || (typeof c === 'object' && !isPlain(c) && typeof c.isCase === 'function')) return D.isCase(c, x);
      if (typeof c === 'string') return c.indexOf(x) !== -1; if (isPlain(c)) return D.containsKey(c, x);
      if (c instanceof Set) return setHas(c, x);
      if (typeof c.contains === 'function') return c.contains(x); if (typeof c.has === 'function') return c.has(x); return false; },
    // Trait/interface registry. Traits are copied into their implementors, so there is
    // no JS class to test with instanceof; the implementor records every name it satisfies.
    // Set as an own property of the constructor -- ES6 statics inherit down the class chain,
    // and a subclass that registers its own list has already had the parent's folded in.
    iface: function(C, names){ C.__ifaces = names; return C; },
    // Groovy enum. Constants are objects on the class carrying name()/ordinal()/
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
      case 'List': case 'ArrayList': case 'LinkedList': return isArr(x) || implementsName(x, 'List');
      // A Set IS a Collection in Groovy, and `as Set` now yields a real JS Set.
      case 'Collection': case 'Iterable': return isArr(x) || (typeof Set !== 'undefined' && x instanceof Set) || implementsName(x, 'Iterable') || implementsName(x, 'Collection');
      case 'Set': case 'HashSet': case 'LinkedHashSet': case 'TreeSet':
        return typeof Set !== 'undefined' && x instanceof Set;
      case 'Map': case 'HashMap': case 'LinkedHashMap': case 'TreeMap': return isPlain(x) || implementsName(x, 'Map');
      case 'Comparable': return typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean' || x instanceof Date || implementsName(x, 'Comparable');
      case 'Entry': return x instanceof Entry; case 'Class': return x instanceof Cls || isClass(x);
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
      if (typeof x === 'object') return typeof x.length === 'function' ? x.length() : Object.keys(x).length; return 0; },
    each: function(c,f){ if (c == null) return c; if (own(c,'each')) return ownCall(c,'each',arguments);
      if (isArr(c) || typeof c === 'string') { toArr(c).forEach(function(v,i){ call1(f,v,i); }); return c; }
      if (isPlain(c)) { entries(c).forEach(function(e,i){ callE(f,e,i); }); return c; }
      if (typeof c.forEach === 'function') { c.forEach(f); return c; }
      toArr(c).forEach(function(v,i){ call1(f,v,i); }); return c; },
    eachWithIndex: function(c,f){ if (c == null) return c;
      if (isArr(c) || typeof c === 'string') { toArr(c).forEach(function(v,i){ f(v,i); }); return c; }
      if (isPlain(c)) { entries(c).forEach(function(e,i){ f.length >= 3 ? f(e.key,e.value,i) : f(e,i); }); return c; }
      if (own(c,'eachWithIndex')) return ownCall(c,'eachWithIndex',arguments); return c; },
    collect: function(c,f,g){ if (c == null) return []; if (c instanceof Iter) c = drain(c); if (own(c,'collect')) return ownCall(c,'collect',arguments);
      if (g !== undefined && typeof f === 'object') { D.addAll(f, D.collect(c, g)); return f; }   // collect(into) { }
      if (isPlain(c)) return entries(c).map(function(e,i){ return callE(f,e,i); });
      if (!f) return toArr(c).slice();
      return toArr(c).map(function(v,i){ return call1(f,v,i); }); },
    findAll: function(c,f){ if (c == null) return c;
      if (typeof c === 'string' && (f instanceof RegExp || typeof f === 'string')) {
        if (typeof arguments[2] === 'function') return D.bgdk(c, 'findAll', slice(arguments, 1));
        return c.match(rxg(f)) || []; }
      if (own(c,'findAll')) return ownCall(c,'findAll',arguments);
      var p = f ? function(v, i){ return truthy(call1(f, v, i)); } : truthy;
      if (isPlain(c)) { var r = {}; entries(c).forEach(function(e){ if (f ? truthy(callE(f,e)) : truthy(e.value)) put(r, e.key, e.value); }); return r; }
      return toArr(c).filter(function(v, i){ return p(v, i); }); },
    // 'a1b2'.find(/[0-9]/) is regex matching, not collection search -- a RegExp is not
    // callable so the collection path threw 'not a function'.
    find: function(c,f){ if (c == null) return null;
      if (!f && isArr(c) && c.$m) return c.find();  // matcher.find()
      if (typeof c === 'string' && (f instanceof RegExp || typeof f === 'string')) {
        var fm = c.match(re(f)), fg = arguments[2]; if (!fm) return typeof fg === 'function' ? '' : null;
        return typeof fg === 'function' ? (fg.length > 1 ? fg.apply(null, slice(fm)) : fg(fm.length > 1 ? slice(fm) : fm[0])) : fm[0]; }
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
    // argument is only a closure when it IS one, [1,2].sum(10) is 13.
    sum: function(c,f){ if (c == null) return null; if (own(c,'sum')) return ownCall(c,'sum',arguments);
      var seed, fn = null;
      if (typeof f === 'function') fn = f; else if (f !== undefined) seed = f;
      var a = toArr(c).map(function(v){ return fn ? call1(fn, v) : v; });
      if (!a.length) return seed !== undefined ? seed : null;
      var t = a.reduce(function(x,y){ return D.plus(x, y); });
      return seed !== undefined ? D.plus(seed, t) : t; },
    // Groovy inject has BOTH arities: inject(seed){a,b->} and inject{a,b->} (first element
    // seeds it). The one-arg form arrived as init=closure, f=undefined -> 'not a function'.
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
      if (c instanceof Set) return setHas(c, x);
      if (typeof c.has === 'function') return c.has(x); return false; },
    containsKey: function(m,k){ if (m == null) return false; if (own(m,'containsKey')) return ownCall(m,'containsKey',arguments);
      if (m instanceof Map) return m.has(k); return hasOwn.call(m, keyStr(k)); },
    keySet: function(m){ if (m == null) return []; if (own(m,'keySet')) return ownCall(m,'keySet',arguments); return keysOf(m); },
    values: function(m){ if (m == null) return []; if (own(m,'values')) return ownCall(m,'values',arguments);
      if (isArr(m)) return m; return keysOf(m).map(function(k){ return mget(m, k); }); },
    // Sorting a MAP yields a MAP in key order (or closure order), not a list of entries.
    sort: function(c,f,g){ if (c == null) return c; if (own(c,'sort')) return ownCall(c,'sort',arguments);
      if (IMM !== null && f !== false && !isPlain(c)) chk(c);
      // sort(false) { } and sort(false, comparator): the flag says "leave the receiver alone"
      if (typeof f === 'boolean' && typeof g === 'function' && isArr(c)) { var cp = f ? c : c.slice();
        if (g.length >= 2) cp.sort(g); else cp.sort(function(x,y){ return cmp(g(x), g(y)); }); return cp; }
      // Groovy List.sort() sorts IN PLACE and returns the SAME list; only sort(false)
      // returns a copy. Returning a copy meant `l.sort(); use(l)` silently used the
      // UNSORTED list -- a wrong answer, not an error.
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
        var so = {}; keyTable(so); es.forEach(function(e){ put(so, e.key, e.value); }); return so; }
      var a = toArr(c).slice(); if (!f) return a.sort(cmp);
      if (f.length >= 2) return a.sort(f);
      return a.sort(function(x,y){ return cmp(f(x), f(y)); }); },
    // Groovy List.unique() also mutates in place and returns the same list.
    unique: function(c,f,g){ if (c == null) return c; var a = toArr(c), r = [], keep = true;
      if (typeof f === 'boolean') { keep = f; f = g; }   // unique(false) returns a copy
      if (IMM !== null && keep) chk(c);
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
      (isPlain(c) ? entries(c) : toArr(c)).forEach(function(v, i){ var r = v instanceof Entry ? callE(f, v, i) : call1(f, v, i); (isArr(r) || r instanceof Set ? toArr(r) : [r]).forEach(function(w){ out.push(w); }); }); return out; },
    min: function(c,f){ if (c == null) return null; if (own(c,'min')) return ownCall(c,'min',arguments);
      var a = toArr(c); if (!a.length) return null;
      var by = isPlain(c) && f ? function(x, y){ return f.length >= 2 ? f(x, y) : cmp(f(x), f(y)); } : cmpBy(f);
      return a.reduce(function(x,y){ return by(x, y) <= 0 ? x : y; }); },
    max: function(c,f){ if (c == null) return null; if (own(c,'max')) return ownCall(c,'max',arguments);
      var a = toArr(c); if (!a.length) return null;
      var by = isPlain(c) && f ? function(x, y){ return f.length >= 2 ? f(x, y) : cmp(f(x), f(y)); } : cmpBy(f);
      return a.reduce(function(x,y){ return by(x, y) >= 0 ? x : y; }); },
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
    // and produced a single NaN key.
    groupBy: function(c,f){ var r = {}, more = slice(arguments, 2); if (c == null) return r;
      if (isArr(f)) { more = f.slice(1); f = f[0]; }                     // groupBy({ }, { }) nests
      if (isPlain(c)) entries(c).forEach(function(e){ var k = callE(f,e); put(mget(r, k) || put(r, k, {}), e.key, e.value); });
      else toArr(c).forEach(function(v){ var k = call1(f, v); (mget(r, k) || put(r, k, [])).push(v); });
      if (more.length) keysOf(r).forEach(function(k){ put(r, k, D.groupBy.apply(null, [mget(r, k)].concat(more))); });
      return r; },
    take: function(c,n){ if (c == null) return c; if (typeof c === 'string') return c.substring(0, n);
      if (lazy(c)) return pull(c, n);
      if (c instanceof Iter) { var ti = []; while (n-- > 0 && c.hasNext()) ti.push(c.next()); return new Iter(ti); }
      if (own(c,'take')) return ownCall(c,'take',arguments); if (isPlain(c)) return mapOf(entries(c).slice(0, n)); return toArr(c).slice(0, n); },
    drop: function(c,n){ if (c == null) return c; if (typeof c === 'string') return c.substring(n);
      if (own(c,'drop')) return ownCall(c,'drop',arguments); if (isPlain(c)) return mapOf(entries(c).slice(n)); return toArr(c).slice(n); },
    remove: function(c,x){ if (c == null) return null; if (own(c,'remove')) return ownCall(c,'remove',arguments);
      if (IMM !== null) chk(c);
      if (isArr(c)) { if (typeof x === 'number') return c.splice(x,1)[0];
        var i = c.findIndex(function(v){ return eq(v,x); }); if (i >= 0) { c.splice(i,1); return true; } return false; }
      if (typeof Set !== 'undefined' && c instanceof Set) { var sx = setFind(c, x); return sx !== undefined && c.delete(sx); }   // Set has delete, not remove
      if (isPlain(c)) { var rk = keyStr(x), old = c[rk], kt = keyed ? KEYS.get(c) : undefined; delete c[rk]; if (kt) kt.delete(rk); return old === undefined ? null : old; } return null; },
    add: function(c,x,y){ if (c == null) return false; if (own(c,'add')) return ownCall(c,'add',arguments);
      if (IMM !== null) chk(c);
      if (isArr(c)) { if (arguments.length >= 3) c.splice(x, 0, y); else c.push(x); return true; }
      if (c instanceof Set) return setAdd(c, x); if (typeof c === 'number') return D.plus(c, x); return false; },
    addAll: function(c,xs,ys){ if (c == null || xs == null) return false; if (own(c,'addAll')) return ownCall(c,'addAll',arguments);
      if (IMM !== null) chk(c);
      if (c instanceof Set) { var az = c.size; toArr(xs).forEach(function(v){ setAdd(c, v); }); return c.size > az; }
      if (isArr(c) && ys !== undefined) { c.splice.apply(c, [xs, 0].concat(toArr(ys))); return true; }   // addAll(index, items)
      if (isArr(c)) { toArr(xs).forEach(function(v){ c.push(v); }); return true; } return false; },
    putAll: function(m,m2){ if (m == null || m2 == null) return m; if (own(m,'putAll')) return ownCall(m,'putAll',arguments);
      if (IMM !== null) chk(m);
      if (isPlain(m) && (isPlain(m2) || isArr(m2))) { if (isArr(m2)) m2.forEach(function(e){ putPair(m, e); }); else putPair(m, m2); return m; }
      Object.assign(m, m2); return m; },
    removeAll: function(c,xs){ if (c == null) return false; if (own(c,'removeAll')) return ownCall(c,'removeAll',arguments);
      if (IMM !== null) chk(c);
      if (c instanceof Set) { var rz = c.size; toArr(c).forEach(function(v){ if (typeof xs === 'function' ? truthy(xs(v)) : D.contains(xs, v)) c.delete(v); }); return c.size < rz; }
      if (isPlain(c) && typeof xs === 'function') { var hits = entries(c).filter(function(e){ return truthy(callE(xs, e)); }); hits.forEach(function(e){ D.remove(c, e.key); }); return hits.length > 0; }
      if (isArr(c)) { if (typeof xs === 'function') { for (var i = c.length - 1; i >= 0; i--) { if (truthy(xs(c[i]))) c.splice(i,1); } return true; }
        var ra = toArr(xs), rn = c.length; for (var j = rn - 1; j >= 0; j--) if (ra.some(function(x){ return eq(c[j], x); })) c.splice(j, 1); return c.length < rn; } return false; },
    clear: function(c){ if (c == null) return c; if (own(c,'clear')) return ownCall(c,'clear',arguments);
      if (IMM !== null) chk(c); if (c instanceof Set) { Set.prototype.clear.call(c); return c; }
      if (isArr(c)) { c.length = 0; return c; } if (isPlain(c)) { Object.keys(c).forEach(function(k){ delete c[k]; }); } return c; },
    replaceAll: function(s,p,rep){ if (s == null) return s; if (own(s,'replaceAll')) return ownCall(s,'replaceAll',arguments);
      // list.replaceAll { } and map.replaceAll { k, v -> } rewrite in place
      if (isArr(s) && s.$m && rep === undefined) return s.replaceAll(p);
      if (isArr(s) && !s.$m) { s.forEach(function(v, i){ s[i] = p(v); }); return null; }
      if (isPlain(s)) { entries(s).forEach(function(e){ put(s, e.key, p(e.key, e.value)); }); return null; }
      return String(s).replace(rxg(p), typeof rep === 'function' ? repFn(rep) : jrep(rep)); },
    // Groovy tokenize(delims) treats the argument as a SET OF CHARACTERS: 'a,b;c'
    // .tokenize(',;') is [a, b, c]. Splitting on the whole string returned one token.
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
    metaClass: function(o){ return D.$mc ? D.$mc(o) : { methods: methodsOf(o) }; },
    cls: function(o){ if (o == null) return clsNamed('null'); if (o instanceof Cls) return clsNamed('Class');
      if (typeof o === 'string') return clsNamed('String'); if (typeof o === 'boolean') return clsNamed('Boolean');
      if (typeof o === 'number') return clsNamed(Math.floor(o) === o ? 'Integer' : 'BigDecimal');
      if (typeof o === 'function') return isClass(o) || tok(o) ? clsNamed('Class') : clsNamed('Closure');
      if (isArr(o)) return clsNamed(o.$rg ? 'IntRange' : 'ArrayList'); if (isPlain(o)) return clsNamed('LinkedHashMap');
      if (o instanceof Set) return clsNamed(o instanceof TreeSet ? 'TreeSet' : 'LinkedHashSet');
      return clsOf(o.constructor); },
    clsOf: clsOf,
    // What the optional runtime modules build on.
    $r: { exc: exc, str: str, eq: eq, eqList: eqList, cmp: cmp, truthy: truthy, isPlain: isPlain, implementsName: implementsName, TreeSet: TreeSet, dgHas: dgHas, gp: gp, lazy: lazy, MAP: MAP, toArr: toArr, entries: entries, keysOf: keysOf, mget: mget, put: put, copyMap: copyMap, immut: immut, call1: call1, callE: callE, cmpBy: cmpBy, slice: slice, tok: tok,
      isClass: isClass, hasOwn: hasOwn, idHash: idHash, methodsOf: methodsOf, props: props, Entry: Entry, Iter: Iter, Cls: Cls, hasStatic: hasStatic, LIST: LIST, STR: STR, DATE: DATE, STATICS: STATICS, raise: raise, pad: pad, epochDay: epochDay, weekday: weekday, MONTHS: MONTHS, DAYS: DAYS,
      datePattern: datePattern, dateOut: dateOut, dateIn: dateIn, hourOf: hourOf, dateOf: dateOf, dateFields: dateFields, setFields: setFields, offsetText: offsetText }
  };
  return D;
})();
// grooscript-runtime globals some app code calls bare. Here, Groovy maps/lists ARE
// plain JS values, so the gs conversion helpers become identity functions when absent.
var _self;   // lexical-owner fallback for closures emitted outside a class context
var toJsObj = (typeof toJsObj !== 'undefined') ? toJsObj : function(x){ return x; };
var toGroovy = (typeof toGroovy !== 'undefined') ? toGroovy : function(x){ return x; };
var toJavascript = (typeof toJavascript !== 'undefined') ? toJavascript : function(x){ return x; };
var toJsMap = (typeof toJsMap !== 'undefined') ? toJsMap : function(x){ return x; };
var toJsArray = (typeof toJsArray !== 'undefined') ? toJsArray : function(x){ return x; };
