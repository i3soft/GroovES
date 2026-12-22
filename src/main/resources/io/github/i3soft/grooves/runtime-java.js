// Stand-ins for Java and Groovy library classes: streams, Optional, JSON, atomics, async. Included when the source uses one.
if (!D$.$java) (function(D){
  D.$java = 1;
  var R = D.$r, J = D.J, str = R.str, truthy = R.truthy, slice = R.slice, isArr = Array.isArray, hasOwn = Object.prototype.hasOwnProperty, isPlain = R.isPlain, toArr = R.toArr, cmpBy = R.cmpBy;
  function raise(n, m){ throw new (R.exc(n))(m); }

  // ---- Optional
  class Optional { constructor(v){ this.value = v === undefined ? null : v; }
    static of(v){ if (v == null) raise('NullPointerException'); return new Optional(v); } static ofNullable(v){ return new Optional(v); } static empty(){ return new Optional(null); }
    isPresent(){ return this.value !== null; } isEmpty(){ return this.value === null; } asBoolean(){ return this.value !== null; }
    get(){ if (this.value === null) raise('NoSuchElementException', 'No value present'); return this.value; } orElseThrow(f){ if (this.value === null && f) throw f(); return this.get(); }
    getAsInt(){ return this.get(); } getAsDouble(){ return this.get(); } getAsLong(){ return this.get(); }
    orElse(d){ return this.value === null ? d : this.value; } orElseGet(f){ return this.value === null ? f() : this.value; } or(f){ return this.value === null ? f() : this; }
    ifPresent(f){ if (this.value !== null) f(this.value); } ifPresentOrElse(f, g){ if (this.value !== null) f(this.value); else g(); }
    map(f){ return this.value === null ? this : new Optional(f(this.value)); } flatMap(f){ return this.value === null ? this : f(this.value); } filter(f){ return this.value === null || truthy(f(this.value)) ? this : new Optional(null); }
    collect(f){ return this.map(f); } stream(){ return new Stream(this.value === null ? [] : [this.value]); } equals(o){ return o instanceof Optional && D.eq(this.value, o.value); }
    toString(){ return this.value === null ? 'Optional.empty' : 'Optional[' + str(this.value) + ']'; } }

  // ---- Streams, pulled one element at a time, so an endless one works.
  class Stream { constructor(src, num){ this.$s = src; this.$num = num; }
    [Symbol.iterator](){ return this.$s[Symbol.iterator](); }
    $g(f, num){ var s = this.$s; return new Stream({ [Symbol.iterator]: function(){ return f(s); } }, num === undefined ? this.$num : num); }
    static of(){ var a = slice(arguments); return new Stream(a.length === 1 && isArr(a[0]) ? a[0] : a); } static empty(){ return new Stream([]); } static ofNullable(x){ return new Stream(x == null ? [] : [x]); }
    static concat(a, b){ return new Stream({ [Symbol.iterator]: function*(){ yield* a; yield* b; } }); } static generate(f){ return new Stream({ [Symbol.iterator]: function*(){ while (true) yield f(); } }); }
    static iterate(x, p, f){ return new Stream({ [Symbol.iterator]: function*(){ var v = x, n = f || p; while (!f || truthy(p(v))) { yield v; v = n(v); } } }); }
    map(f){ return this.$g(function*(s){ for (var v of s) yield f(v); }); } filter(f){ return this.$g(function*(s){ for (var v of s) if (truthy(f(v))) yield v; }); }
    flatMap(f){ return this.$g(function*(s){ for (var v of s) { var r = f(v); if (r != null) yield* (r instanceof Stream ? r : toArr(r)); } }); } mapMulti(f){ return this.flatMap(function(v){ var r = []; f(v, function(x){ r.push(x); }); return r; }); }
    mapToInt(f){ return this.map(f).$n(true); } mapToLong(f){ return this.map(f).$n(true); } mapToDouble(f){ return this.map(f).$n(true); } mapToObj(f){ return this.map(f).$n(false); } boxed(){ return this.$n(false); }
    asLongStream(){ return this; } asDoubleStream(){ return this; } $n(b){ this.$num = b; return this; } parallel(){ return this; } sequential(){ return this; } unordered(){ return this; } onClose(){ return this; } close(){}
    limit(n){ return this.$g(function*(s){ if (n <= 0) return; var i = 0; for (var v of s) { yield v; if (++i >= n) return; } }); } skip(n){ return this.$g(function*(s){ var i = 0; for (var v of s) if (i++ >= n) yield v; }); }
    takeWhile(f){ return this.$g(function*(s){ for (var v of s) { if (!truthy(f(v))) return; yield v; } }); } dropWhile(f){ return this.$g(function*(s){ var on = false; for (var v of s) if (on || (on = !truthy(f(v)))) yield v; }); }
    peek(f){ return this.$g(function*(s){ for (var v of s) { f(v); yield v; } }); } sorted(f){ return this.$g(function*(s){ yield* Array.from(s).sort(cmpBy(f)); }); } distinct(){ return this.$g(function*(s){ yield* D.asSet(Array.from(s)); }); }
    toArray(){ return Array.from(this); } toList(){ return R.immut(Array.from(this)); } toSet(){ return D.asSet(Array.from(this)); } toMutableList(){ return Array.from(this); } iterator(){ return new R.Iter(Array.from(this)); }
    collect(c, acc){ if (c === undefined) return Array.from(this); if (c instanceof Collector) return c.f(Array.from(this)); if (acc) { var r = c(); this.forEach(function(v){ acc(r, v); }); return r; } return this.map(c).toArray(); }
    forEach(f){ for (var v of this) f(v); } forEachOrdered(f){ this.forEach(f); } each(f){ this.forEach(f); return this; } count(){ return Array.from(this).length; }
    reduce(a, f){ var has = f !== undefined, r = has ? a : null; if (!has) f = a; for (var v of this) { r = has ? f(r, v) : v; has = true; } return arguments.length > 1 ? r : new Optional(r); }
    anyMatch(f){ for (var v of this) if (truthy(f(v))) return true; return false; } allMatch(f){ for (var v of this) if (!truthy(f(v))) return false; return true; } noneMatch(f){ return !this.anyMatch(f); }
    findFirst(){ for (var v of this) return new Optional(v); return new Optional(null); } findAny(){ return this.findFirst(); }
    min(f){ var a = Array.from(this).sort(cmpBy(f)); return new Optional(a[0]); } max(f){ var a = Array.from(this), by = cmpBy(f); return new Optional(a.length ? a.reduce(function(x, y){ return by(x, y) >= 0 ? x : y; }) : null); }
    sum(){ return Array.from(this).reduce(function(x, y){ return D.plus(x, y); }, 0); } average(){ var a = Array.from(this); return new Optional(a.length ? D.sum(a) / a.length : null); } summaryStatistics(){ return new Stats(Array.from(this)); }
    toString(){ return 'java.util.stream.ReferencePipeline'; } }
  class Stats { constructor(a){ this.count = a.length; this.sum = D.sum(a) || 0; this.min = D.min(a); this.max = D.max(a); this.average = a.length ? this.sum / a.length : 0; } }
  function ints(a, b){ return new Stream({ [Symbol.iterator]: function*(){ for (var i = a; i < b; i++) yield i; } }, true); }
  var Num = { range: ints, rangeClosed: function(a, b){ return ints(a, b + 1); }, of: function(){ return Stream.of.apply(null, arguments).$n(true); }, iterate: Stream.iterate, generate: Stream.generate, empty: Stream.empty, concat: Stream.concat };
  R.LIST.stream = R.LIST.parallelStream = function(o){ return new Stream(o); };

  class Collector { constructor(f){ this.f = f; } }
  function col(f){ return new Collector(f); }
  function run(c, a){ return c ? c.f(a) : a; }
  function group(a, f, down, init){ var m = init || {}; a.forEach(function(v){ var k = f(v); (R.mget(m, k) || R.put(m, k, [])).push(v); }); R.keysOf(m).forEach(function(k){ R.put(m, k, run(down, R.mget(m, k))); }); return m; }
  var Collectors = { toList: function(){ return col(function(a){ return a; }); }, toSet: function(){ return col(function(a){ return D.asSet(a); }); }, toUnmodifiableList: function(){ return col(function(a){ return R.immut(a); }); },
    toUnmodifiableSet: function(){ return col(function(a){ return R.immut(D.asSet(a)); }); }, toCollection: function(f){ return col(function(a){ var r = f(); D.addAll(r, a); return r; }); },
    joining: function(d, p, s){ return col(function(a){ return (p || '') + a.map(str).join(d || '') + (s || ''); }); },
    toMap: function(k, v, m, mk){ return col(function(a){ var r = mk ? mk() : {}; a.forEach(function(x){ var kk = k(x), vv = v(x); if (D.containsKey(r, kk)) { if (!m) raise('IllegalStateException', 'Duplicate key ' + str(kk) + ' (attempted merging values ' + str(R.mget(r, kk)) + ' and ' + str(vv) + ')'); vv = m(R.mget(r, kk), vv); } R.put(r, kk, vv); }); return r; }); },
    groupingBy: function(f, x, y){ return col(function(a){ return y ? group(a, f, y, x()) : group(a, f, x); }); },
    partitioningBy: function(f, d){ return col(function(a){ var r = {}; R.put(r, false, run(d, a.filter(function(v){ return !truthy(f(v)); }))); R.put(r, true, run(d, a.filter(function(v){ return truthy(f(v)); }))); return r; }); },
    counting: function(){ return col(function(a){ return a.length; }); }, mapping: function(f, d){ return col(function(a){ return run(d, a.map(function(v){ return f(v); })); }); }, filtering: function(f, d){ return col(function(a){ return run(d, a.filter(function(v){ return truthy(f(v)); })); }); },
    flatMapping: function(f, d){ return col(function(a){ return run(d, new Stream(a).flatMap(f).toArray()); }); }, reducing: function(z, f){ return col(function(a){ return a.reduce(function(x, y){ return f(x, y); }, z); }); },
    minBy: function(f){ return col(function(a){ return new Stream(a).min(f); }); }, maxBy: function(f){ return col(function(a){ return new Stream(a).max(f); }); }, collectingAndThen: function(d, f){ return col(function(a){ return f(run(d, a)); }); },
    teeing: function(x, y, f){ return col(function(a){ return f(run(x, a.slice()), run(y, a)); }); } };
  ['Int', 'Long', 'Double'].forEach(function(n){ Collectors['summing' + n] = function(f){ return col(function(a){ return D.sum(a.map(function(v){ return f(v); })) || 0; }); };
    Collectors['averaging' + n] = function(f){ return col(function(a){ return a.length ? D.sum(a.map(function(v){ return f(v); })) / a.length : 0; }); }; Collectors['summarizing' + n] = function(f){ return col(function(a){ return new Stats(a.map(function(v){ return f(v); })); }); }; });

  // ---- Collections and small values
  class PriorityQueue { constructor(x, y){ this.$a = []; this.$by = cmpBy(typeof x === 'function' ? x : typeof y === 'function' ? y : null); if (x != null && typeof x === 'object') this.addAll(x); }
    add(v){ this.$a.push(v); this.$a.sort(this.$by); return true; } offer(v){ return this.add(v); } addAll(c){ toArr(c).forEach(this.add, this); return true; } leftShift(v){ this.add(v); return this; }
    poll(){ return this.$a.length ? this.$a.shift() : null; } remove(v){ if (arguments.length) return D.removeAll(this.$a, [v]); if (!this.$a.length) raise('NoSuchElementException'); return this.$a.shift(); }
    peek(){ return this.$a.length ? this.$a[0] : null; } size(){ return this.$a.length; } isEmpty(){ return !this.$a.length; } asBoolean(){ return this.$a.length > 0; } clear(){ this.$a = []; } contains(v){ return D.contains(this.$a, v); }
    iterator(){ return new R.Iter(this.$a.slice()); } toString(){ return str(this.$a); } }
  class StringJoiner { constructor(d, p, s){ this.$d = d; this.$p = p || ''; this.$x = s || ''; this.$a = []; } add(v){ this.$a.push(str(v)); return this; } length(){ return this.toString().length; }
    setEmptyValue(v){ this.$e = v; return this; } toString(){ return !this.$a.length && this.$e !== undefined ? this.$e : this.$p + this.$a.join(this.$d) + this.$x; } }
  class Atomic { constructor(v){ this.v = v === undefined ? 0 : v; } get(){ return this.v; } set(v){ this.v = v; } intValue(){ return this.v; } longValue(){ return this.v; } getPlain(){ return this.v; } lazySet(v){ this.v = v; }
    getAndSet(v){ var p = this.v; this.v = v; return p; } incrementAndGet(){ return ++this.v; } decrementAndGet(){ return --this.v; } getAndIncrement(){ return this.v++; } getAndDecrement(){ return this.v--; } addAndGet(n){ return this.v += n; } getAndAdd(n){ var p = this.v; this.v += n; return p; }
    updateAndGet(f){ return this.v = f(this.v); } getAndUpdate(f){ var p = this.v; this.v = f(p); return p; } accumulateAndGet(x, f){ return this.v = f(this.v, x); } compareAndSet(a, b){ if (!D.eq(this.v, a)) return false; this.v = b; return true; }
    next(){ return new Atomic(this.v + 1); } toString(){ return str(this.v); } }
  class AtomicRef extends Atomic { constructor(v){ super(v === undefined ? null : v); } } class AtomicBool extends Atomic { constructor(v){ super(!!v); } }
  function hex(n){ var s = ''; while (n-- > 0) s += Math.floor(Math.random() * 16).toString(16); return s; }
  class UUID { constructor(s){ this.s = s; } static randomUUID(){ return new UUID(hex(8) + '-' + hex(4) + '-4' + hex(3) + '-' + '89ab'.charAt(Math.floor(Math.random() * 4)) + hex(3) + '-' + hex(12)); } static fromString(s){ return new UUID(s.toLowerCase()); }
    equals(o){ return o instanceof UUID && o.s === this.s; } hashCode(){ return D.hash(this.s); } toString(){ return this.s; } }
  // java.util.Random: the same numbers as Java for the same seed. The 48-bit state is held as two halves.
  class Random { constructor(seed){ seed = seed === undefined ? Math.floor(Math.random() * 9007199254740991) : seed; var hi = Math.floor(seed / 16777216), lo = seed - hi * 16777216; this.h = ((hi & 0xffffff) ^ 0x5DE) >>> 0; this.l = (lo ^ 0xECE66D) >>> 0; }
    $n(bits){ var a = this.l * 0xECE66D, lo = a % 16777216 + 0xB, c = Math.floor(a / 16777216) + Math.floor(lo / 16777216), l = lo % 16777216;
      var h = (c + this.l * 0x5DE + (this.h * 0xECE66D) % 16777216) % 16777216; this.l = l; this.h = h; return Math.floor((h * 16777216 + l) / Math.pow(2, 48 - bits)); }
    nextInt(a, b){ if (b !== undefined) return a + this.nextInt(b - a); if (a === undefined) return this.$n(32) | 0; if (a <= 0) raise('IllegalArgumentException', 'bound must be positive'); if ((a & -a) === a) return Math.floor(a * this.$n(31) / 2147483648);
      var r, v; do { r = this.$n(31); v = r % a; } while (r - v + (a - 1) > 2147483647); return v; }
    nextBoolean(){ return this.$n(1) !== 0; } nextDouble(){ return (this.$n(26) * 134217728 + this.$n(27)) / 9007199254740992; } nextFloat(){ return this.$n(24) / 16777216; }
    nextLong(){ return (this.$n(32) | 0) * 4294967296 + (this.$n(32) | 0); }
    nextGaussian(){ if (this.g !== undefined) { var g = this.g; this.g = undefined; return g; } var a, b, s; do { a = 2 * this.nextDouble() - 1; b = 2 * this.nextDouble() - 1; s = a * a + b * b; } while (s >= 1 || s === 0); var m = Math.sqrt(-2 * Math.log(s) / s); this.g = b * m; return a * m; } }
  class Expando { constructor(m){ if (m) Object.keys(m).forEach(function(k){ this.setProperty(k, m[k]); }, this); } setProperty(k, v){ if (typeof v === 'function') v.delegate = this; this[k] = v; } methodMissing(n, a){ return raise('MissingMethodException', 'No signature of method: groovy.util.Expando.' + n + '()'); } getProperties(){ var r = {}, o = this; Object.keys(o).forEach(function(k){ r[k] = o[k]; }); return r; }
    propertyMissing(){ return null; } toString(){ return '{' + Object.keys(this).map(function(k){ return k + '=' + str(this[k]); }, this).join(', ') + '}'; } }
  class Tuple { constructor(a){ this.$a = a; a.forEach(function(v, i){ this['v' + (i + 1)] = v; this['getV' + (i + 1)] = function(){ return v; }; }, this); } size(){ return this.$a.length; } get(i){ return this.$a[i]; } getAt(i){ return D.getAt(this.$a, i); }
    iterator(){ return new R.Iter(this.$a.slice()); } toArray(){ return this.$a.slice(); } equals(o){ return D.eq(this.$a, o instanceof Tuple ? o.$a : o); } hashCode(){ return D.hash(this.$a); } compareTo(o){ return R.cmp(this.$a, o.$a); } subList(a, b){ return this.$a.slice(a, b); } toString(){ return str(this.$a); } }
  function tupleOf(){ return new Tuple(slice(arguments)); }
  function mkTuple(){ return new Tuple(slice(arguments)); }
  function enumMap(x){ var m = D.sortedMap(isPlain(x) ? x : undefined); return m; }
  function EnumMap(x){ return enumMap(x); }
  function PlainTuple(){ return mkTuple.apply(null, arguments.length === 1 && isArr(arguments[0]) ? arguments[0] : arguments); }
  var EnumSet = { of: function(){ return D.treeSet(slice(arguments)); }, noneOf: function(){ return D.treeSet(); }, allOf: function(C){ return D.treeSet(C.values()); }, copyOf: function(c){ return D.treeSet(c); }, range: function(a, b){ return D.treeSet(D.range(a, b, true)); },
    complementOf: function(s){ var a = Array.from(s); return D.treeSet(a.length ? a[0].constructor.values().filter(function(v){ return !s.has(v); }) : []); } };

  // ---- Text
  function utf8(s){ return unescape(encodeURIComponent(s)).split('').map(function(c){ return c.charCodeAt(0); }); }
  var A64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function enc64(x){ var b = typeof x === 'string' ? utf8(x) : x, r = '', i, n; for (i = 0; i < b.length; i += 3) { n = (b[i] & 255) << 16 | (b[i + 1] & 255) << 8 | (b[i + 2] & 255); r += A64.charAt(n >> 18) + A64.charAt(n >> 12 & 63) + (i + 1 < b.length ? A64.charAt(n >> 6 & 63) : '=') + (i + 2 < b.length ? A64.charAt(n & 63) : '='); } return r; }
  function dec64(s){ var r = [], n = 0, k = 0; s = str(s).replace(/-/g, '+').replace(/_/g, '/'); for (var i = 0; i < s.length; i++) { var v = A64.indexOf(s.charAt(i)); if (v < 0) continue; n = n << 6 | v; k += 6; if (k >= 8) { k -= 8; var b = n >> k & 255; r.push(b > 127 ? b - 256 : b); } n &= 0xffff; } return r; }
  function enc(url, pad){ return { encodeToString: function(b){ var r = enc64(b); if (url) r = r.replace(/\+/g, '-').replace(/\//g, '_'); return pad ? r.replace(/=+$/, '') : r; }, encode: function(b){ return utf8(this.encodeToString(b)); }, withoutPadding: function(){ return enc(url, true); } }; }
  var Base64 = { getEncoder: function(){ return enc(); }, getUrlEncoder: function(){ return enc(true); }, getMimeEncoder: function(){ return enc(); }, getDecoder: function(){ return { decode: dec64 }; }, getUrlDecoder: function(){ return { decode: dec64 }; }, getMimeDecoder: function(){ return { decode: dec64 }; } };
  R.STR.decodeBase64 = dec64; R.STR.encodeBase64 = R.LIST.encodeBase64 = enc64; R.LIST.encodeHex = function(o){ return o.map(function(b){ return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); };
  var URLEncoder = { encode: function(s){ return encodeURIComponent(str(s)).replace(/%20/g, '+').replace(/[!'()~]/g, function(c){ return '%' + c.charCodeAt(0).toString(16).toUpperCase(); }); } };
  var URLDecoder = { decode: function(s){ return decodeURIComponent(str(s).replace(/\+/g, ' ')); } };
  class TimeZone { constructor(id){ this.id = id; this.ID = id; } static getTimeZone(id){ return new TimeZone(id); } static getDefault(){ return new TimeZone(typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC'); } getID(){ return this.id; }
    // The moment whose local fields read as d's fields in this zone, which is what a formatter prints.
    shift(d){ if (/^(UTC|GMT|Z)$/.test(this.id)) return new Date(d.getTime() + d.getTimezoneOffset() * 60000); return new Date(d.toLocaleString('en-US', { timeZone: this.id })); } toString(){ return this.id; } }

  // ---- JSON
  function quote(s){ return JSON.stringify(s).replace(/[\u007f-\uffff]/g, function(c){ return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); }); }
  function pad2(n){ return (n < 10 ? '0' : '') + n; }
  function toJson(x){ if (x == null) return 'null'; if (typeof x === 'number' || typeof x === 'boolean') return String(x); if (typeof x === 'string') return quote(x);
    if (x instanceof Date) return '"' + x.getUTCFullYear() + '-' + pad2(x.getUTCMonth() + 1) + '-' + pad2(x.getUTCDate()) + 'T' + pad2(x.getUTCHours()) + ':' + pad2(x.getUTCMinutes()) + ':' + pad2(x.getUTCSeconds()) + '+0000"';
    if (x instanceof JsonBuilder) return toJson(x.content);
    if (isPlain(x)) return '{' + R.entries(x).map(function(e){ return quote(str(e.key)) + ':' + toJson(e.value); }).join(',') + '}';
    if (isArr(x) || x instanceof Set || typeof x.iterator === 'function') return '[' + toArr(x).map(toJson).join(',') + ']';
    if (x instanceof Expando) return toJson(x.getProperties()); if (x.constructor && x.constructor.$gsEnum) return quote(x.name());
    if (typeof x.$gsBind === 'function') return '{' + R.props(x).map(function(k){ return quote(k) + ':' + toJson(R.gp(x, k)); }).join(',') + '}';
    return quote(str(x)); }
  function pretty(x, ind){ var i2 = ind + '    ', ks; if (x === null || typeof x !== 'object') return typeof x === 'string' ? quote(x) : String(x);
    if (isArr(x)) return x.length ? '[\n' + x.map(function(v){ return i2 + pretty(v, i2); }).join(',\n') + '\n' + ind + ']' : '[\n' + i2 + '\n' + ind + ']';
    ks = Object.keys(x); return ks.length ? '{\n' + ks.map(function(k){ return i2 + quote(k) + ': ' + pretty(x[k], i2); }).join(',\n') + '\n' + ind + '}' : '{\n' + i2 + '\n' + ind + '}'; }
  function parse(s){ try { return JSON.parse(str(s)); } catch (e) { raise('JsonException', e.message); } }
  var JsonOutput = { toJson: toJson, prettyPrint: function(s){ return pretty(parse(s), ''); } };
  class JsonSlurper { parseText(s){ return parse(s); } parse(s){ return parse(isArr(s) ? D.newStr(s) : s); } setType(){ return this; } }
  function record(f){ var out = {}, d = { methodMissing: function(n, a){ out[n] = item(a); return out[n]; }, setProperty: function(n, v){ out[n] = v; } };
    var pd = f.delegate, ps = f.resolveStrategy; f.delegate = d; f.resolveStrategy = 1; try { f(d); } finally { f.delegate = pd; f.resolveStrategy = ps; } return out; }
  function item(a){ var l = a[a.length - 1]; if (a.length === 1) return typeof l === 'function' ? record(l) : l;
    if (a.length === 2 && typeof l === 'function') { if (isPlain(a[0])) return Object.assign({}, a[0], record(l)); return toArr(a[0]).map(function(v){ return record(Object.assign(function(){ return l.call(this, v); }, {})); }); } return a; }
  class JsonBuilder { constructor(c){ this.content = c === undefined ? null : c; } call(){ return this.content = item(slice(arguments)); } methodMissing(n, a){ this.content = {}; this.content[n] = item(a); return this.content; }
    getContent(){ return this.content; } toString(){ return toJson(this.content); } toPrettyString(){ return JsonOutput.prettyPrint(this.toString()); } }

  // ---- async { }, await and Awaitable on promises
  D.async = function(f){ return new Promise(function(ok){ ok(f()); }); };
  D.aiter = function(x){ return x != null && (typeof x[Symbol.asyncIterator] === 'function' || typeof x[Symbol.iterator] === 'function') ? x : D.iter(x); };
  D.undefer = async function(fs){ var err = null; while (fs.length) try { await fs.pop()(); } catch (e) { if (!err) err = e; } if (err) throw err; };
  function all(){ var a = slice(arguments); if (a.length === 1 && isArr(a[0])) a = a[0]; return a; }
  function after(ms){ return new Promise(function(ok){ setTimeout(function(){ ok(null); }, ms); }); }
  function ms(x){ return typeof x === 'number' ? x : typeof x.toMillis === 'function' ? x.toMillis() : Number(x); }
  var Awaitable = { all: function(){ return Promise.all(all.apply(null, arguments)); }, any: function(){ return Promise.race(all.apply(null, arguments)); }, of: function(x){ return Promise.resolve(x); }, failed: function(e){ return Promise.reject(e); },
    first: function(){ var a = all.apply(null, arguments); return new Promise(function(ok, no){ var left = a.length; a.forEach(function(p){ Promise.resolve(p).then(ok, function(e){ if (--left === 0) no(e); }); }); }); },
    allSettled: function(){ return Promise.all(all.apply(null, arguments).map(function(p){ return Promise.resolve(p).then(function(v){ return { success: true, failure: false, value: v, error: null }; }, function(e){ return { success: false, failure: true, value: null, error: e }; }); })); },
    delay: function(d){ return after(ms(d)); }, orTimeout: function(p, d){ return Promise.race([p, after(ms(d)).then(function(){ raise('TimeoutException', 'Timed out after ' + ms(d) + ' ms'); })]); },
    completeOnTimeout: function(p, v, d){ return Promise.race([p, after(ms(d)).then(function(){ return v; })]); } };

  Object.assign(J, { Optional: Optional, OptionalInt: Optional, OptionalLong: Optional, OptionalDouble: Optional, Stream: Stream, IntStream: Num, LongStream: Num, DoubleStream: Num, Collectors: Collectors, PriorityQueue: PriorityQueue, StringJoiner: StringJoiner,
    AtomicInteger: Atomic, AtomicLong: Atomic, LongAdder: Atomic, AtomicReference: AtomicRef, AtomicBoolean: AtomicBool, UUID: UUID, Random: Random, SecureRandom: Random, Expando: Expando, Tuple: PlainTuple, EnumMap: EnumMap, EnumSet: EnumSet,
    Base64: Base64, URLEncoder: URLEncoder, URLDecoder: URLDecoder, TimeZone: TimeZone, JsonOutput: JsonOutput, JsonSlurper: JsonSlurper, JsonSlurperClassic: JsonSlurper, JsonBuilder: JsonBuilder, Awaitable: Awaitable, SimpleEntry: R.Entry });
  PlainTuple.tuple = tupleOf; for (var i = 1; i <= 9; i++) J['Tuple' + i] = mkTuple;
})(D$);
