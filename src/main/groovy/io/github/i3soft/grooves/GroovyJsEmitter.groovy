package io.github.i3soft.grooves

import org.codehaus.groovy.control.CompilerConfiguration
import org.codehaus.groovy.control.CompilationUnit
import org.codehaus.groovy.control.Phases
import org.codehaus.groovy.ast.*
import org.codehaus.groovy.ast.expr.*
import org.codehaus.groovy.ast.stmt.*

/**
 * GroovyJsEmitter -- the GroovES Groovy-to-JavaScript emitter.
 *
 * ONE INSTANCE PER TRANSPILE. The emitter is a stateful walk over the AST ({@code _sb},
 * {@code _jsLine}, the per-class member sets ...), so a shared instance would have to serialise
 * every conversion. Construct one, call {@link #transpile} once, drop it. Caching belongs to the
 * caller (Dymico's {@code GroovyJsTranspilerService} keys on version + md5(source)).
 *
 * LINEAGE. Inspired by GrooScript (https://www.grooscript.org); written as the "V4" emitter of
 * Dymico's DymicoScript and run in the Dymico platform before it became GroovES.
 * {@code GroovyJsEmitterParitySpec} holds recorded output hashes and fails if the emitter drifts.
 *
 * Emits modern JS (class/arrow/let/const/template-literals) with its OWN runtime `D$`
 * (no grooscript gs.* dependency) and a real line+column source map.
 *
 * ARCHITECTURE (v4m2): Groovy is dynamically typed -- at CONVERSION phase the receiver of
 * `x.each{}` is unknown (List? Map? String? user class?). So GDK collection/string methods
 * are NOT emitted as native JS calls; they route through D$ dispatch helpers:
 *   own-method-first (moment/Set/user classes keep their methods) -> Array -> String ->
 *   plain-object(Map), with Groovy-truth predicates and closure-arity handling
 *   ({k,v ->} on maps, 1-param sort extractors vs 2-param comparators).
 * Reflection needed by VueComponent.register(): D$.metaClass(obj).methods walks the ES6
 * prototype chain (class methods are non-enumerable); getClass() -> D$.cls(obj); dynamic
 * property access this."${name}" -> obj[name].
 *
 * TARGET RUNTIME: Cordova native WebViews -- iOS deployment-target 13.0, Android minSdk 26.
 * iOS 13.0-13.3 lacks optional chaining, so V4 emits NO `?.`/`??` (D$.sp + IIFE guards),
 * and avoids ES2021+ (e.g. native String.replaceAll).
 *
 * Groovy scope: 3.0 syntax (platform is Groovy 3.0.25); Groovy 4.0 is a platform-parser
 * blocker (feature request filed). @GsNative bodies are emitted verbatim from their block
 * comment. Superclass members resolve by NAME against the bundle's ClassNodes (CONVERSION-
 * phase superclass refs are unresolved stubs).
 *
 * GDK ON JS BUILT-INS: grooscript shipped Groovy behaviour by building augmented objects
 * (gs.date() carried a format()); V4 emits the PLAIN JS built-in, so any GDK method Groovy
 * puts on Date/String/Number has to live in D$ or mc throws "No method X on Y".
 * D$.dfmt (Date.format, v4m36) is the pattern to copy when the next one turns up.
 */
class GroovyJsEmitter {

    /**
     * The salt/source label this emitter reports in its results ({@code source}) and that the
     * service folds into its cache keys. Passed in so the emitter itself carries no version.
     */
    final String version

    GroovyJsEmitter(String version) {
        this.version = version
    }

    // GDK methods routed through the D$ dispatch runtime (receiver type unknown at compile time)
    private static final Set GDK_ROUTED = [
        'each','eachWithIndex','collect','findAll','find','any','every','sum','inject','join',
        'contains','containsKey','keySet','values','size','length','sort','unique','first','last',
        'reverse','flatten','collectMany','min','max','count','groupBy','take','drop','remove',
        'add','addAll','putAll','removeAll','clear','replaceAll','tokenize','padLeft','padRight',
        'isNumber','toInteger','toFloat','toDouble','toBoolean','times','toString','getClass','clone',
        'capitalize','uncapitalize',
    ] as Set

    // ---- emit state (reset per transpile) ----
    private StringBuilder _sb
    private int _jsLine
    private int _jsCol
    private int _indentN
    private List _mappings
    private List _srcLines         // original source lines (for @GsNative verbatim extraction)
    private Set _allClassNames
    private Map _classNodesByName  // nameWithoutPackage -> real ClassNode (for hierarchy walks)
    private Set _traitNames        // @Trait classes: mixed into implementors, never emitted
    private Set _ifaceNames        // interfaces: no bodies, never emitted
    private Set _curFields
    private Set _curMethods
    private Set _curStaticMethods
    private Set _curStaticFields
    private Set _curLocals
    private String _curClassName
    private int _inClosure = 0   // >0 while emitting a user closure body (field refs -> _self)
    private boolean _inStatic = false  // static method/init: instance members NOT in scope
    private boolean _varTarget = false // emitting an assignment TARGET: never wrap in D$.fs (read-only lookup)
    private int _inAsync = 0           // >0 inside a function emitted `async` (its .await() calls emit `await`)
    // Bundle line of the current module's line 1, minus 1. Zero when the bundle was parsed
    // as one unit; non-zero once each source FILE is parsed separately, because the source
    // map and @GsNative verbatim extraction both index the concatenated bundle.
    private int _lineOffset = 0
    private Map _offsetByModule = null   // ModuleNode -> that offset

    /** Transpile modern JS. Returns [success, js, map, errors, warnings, source]. */
    Map transpile(String src, Set roles = null, List parts = null) {
        try {
            long __tParse = System.currentTimeMillis()
            def modules = parseModules(src, parts)
            long __tEmit = System.currentTimeMillis()
            _sb = new StringBuilder()
            _srcLines = src.readLines()
            _jsLine = 0; _jsCol = 0; _indentN = 0; _mappings = []
            _lineOffset = 0

            // include nested inner classes FLATTENED to their simple name (grooscript-style);
            // skip anonymous classes (Outer$1)
            def userClasses = modules.collectMany { mod ->
                mod.classes.findAll {
                    !it.isScript() && !it.name.startsWith('_') && !(it.nameWithoutPackage ==~ /.*\$\d+$/)
                }
            }

            // @Secured gating: with a role set supplied, classes requiring roles the user
            // lacks are excluded (TODO in transmission/convert: "check the Secured for the class")
            def excluded = [] as Set
            if (roles != null) {
                userClasses = userClasses.findAll { cn ->
                    def req = securedRolesOf(cn)
                    if (req == null || req.isEmpty()) return true       // unannotated / @Secured([]) / grooscript='allow'
                    if (req.any { roles.contains(it) }) return true
                    excluded << simpleClassName(cn)
                    false
                }
            }

            emitPreamble()

            // User classes -- declared first (ES6 classes are not hoisted).
            // Traits and interfaces are NOT emitted as JS classes [v4m53]: a trait's members are
            // COPIED into every implementing class (Groovy's own model -- the class's own
            // declaration always wins), and an interface has no bodies at all. Both stay in
            // _classNodesByName so member resolution still sees them, and both are registered
            // on the implementor for instanceof.
            _allClassNames = (userClasses.collect { simpleClassName(it) } as Set)
            if (userClasses) {
                _classNodesByName = userClasses.collectEntries { [(simpleClassName(it)): it] }
                _traitNames = userClasses.findAll { isTrait(it) }.collect { simpleClassName(it) } as Set
                _ifaceNames = userClasses.findAll { it.isInterface() }.collect { simpleClassName(it) } as Set
                emitUserClasses(userClasses.findAll { !isTrait(it) && !it.isInterface() })
            }

            // Script-level methods (def foo(){}) -> hoisted function declarations
            modules.each { mod ->
                mod.classes.findAll { it.isScript() }.each { sc ->
                    sc.methods.each { m ->
                        if (m.name == 'main' || m.name == 'run' || m.name == '$main') return
                        emitScriptMethod(m)
                    }
                }
            }

            // Script-binding variables: a bare `x = ...` at script level (no def) lives in
            // Groovy's Binding. Declare each once, so strict-mode engines accept the write and
            // class bodies reading it through D$.fs find a real global [v4m50].
            def bound = bindingNames(modules)
            if (bound) line('var ' + bound.join(', ') + ';')

            // Script body statements
            modules.each { mod ->
                _lineOffset = offsetOfModule(mod)
                scriptStatements(mod).each { st ->
                    if (excluded && referencesAny(st, excluded)) {
                        line('/* secured: statement omitted */')
                        return
                    }
                    emitStmt(st)
                }
            }

            def js = _sb.toString()
            long __tMap = System.currentTimeMillis()
            def map = buildSourceMap(src)
            long __tEnd = System.currentTimeMillis()
            // Cold-path cost split. The three phases have different fixes, and without the
            // split every slow-bundle report lands on the emitter by default -- which the
            // measurements say is the SMALLEST of the three.
            def timings = [parse: __tEmit - __tParse, emit: __tMap - __tEmit, map: __tEnd - __tMap,
                           mappings: _mappings.size(), srcLen: src.length(), jsLen: js.length()]
            [success: true, js: js, map: map, errors: [], warnings: [], source: version,
             timings: timings, securedExcluded: (excluded as List)]
        } catch (Throwable t) {
            [success: false, js: null, map: null, source: version,
             errors: [t.message ?: t.class.name] + (t.stackTrace ? [t.stackTrace.take(3)*.toString().join(' | ')] : [])]
        }
    }

    /**
     * @Secured roles required by a class. null = not annotated; [] = explicitly public
     * (@Secured([]) or @Secured(grooscript='allow')); non-empty = require intersection.
     */
    private List securedRolesOf(ClassNode cn) {
        def ann = cn.annotations?.find { it.classNode?.nameWithoutPackage == 'Secured' }
        if (!ann) return null
        def gm = ann.getMember('grooscript')
        if (gm instanceof ConstantExpression && 'allow'.equalsIgnoreCase(gm.value?.toString())) return []
        def v = ann.getMember('value')
        def result = []
        if (v instanceof ListExpression) {
            v.expressions.each { if (it instanceof ConstantExpression) result << it.value.toString() }
        } else if (v instanceof ConstantExpression) {
            result << v.value.toString()
        }
        result
    }

    /** True if the statement references any of the given class names (ctor/class/identifier). */
    private boolean referencesAny(Statement st, Set names) {
        def found = [false]
        def me = this
        st.visit(new org.codehaus.groovy.ast.CodeVisitorSupport() {
            void visitConstructorCallExpression(ConstructorCallExpression e) {
                if (names.contains(me.simpleTypeName(e.type.nameWithoutPackage))) found[0] = true
                super.visitConstructorCallExpression(e)
            }
            void visitClassExpression(ClassExpression e) {
                if (names.contains(me.simpleTypeName(e.type.nameWithoutPackage))) found[0] = true
                super.visitClassExpression(e)
            }
            void visitVariableExpression(VariableExpression e) {
                if (names.contains(e.name)) found[0] = true
                super.visitVariableExpression(e)
            }
        })
        found[0]
    }

    /**
     * True if this function body calls `.await()` in ITS OWN scope -- nested closures are
     * their own async boundary, so they are not descended into [v4m50].
     */
    private boolean hasAwait(ASTNode node) {
        if (node == null) return false
        def found = [false]
        def v = new org.codehaus.groovy.ast.CodeVisitorSupport() {
            void visitMethodCallExpression(MethodCallExpression e) {
                if (e.methodAsString == 'await' && !(e.arguments instanceof TupleExpression && e.arguments.expressions)) found[0] = true
                super.visitMethodCallExpression(e)
            }
            void visitClosureExpression(ClosureExpression e) { }
        }
        if (node instanceof Statement) node.visit(v)
        else if (node instanceof Expression) node.visit(v)
        found[0]
    }

    /** Names assigned at script level without a declaration anywhere in the bundle. */
    private List bindingNames(List modules) {
        def declared = [] as Set
        def assigned = new LinkedHashSet()
        def v = new org.codehaus.groovy.ast.CodeVisitorSupport() {
            void visitDeclarationExpression(DeclarationExpression e) {
                def l = e.leftExpression
                if (l instanceof VariableExpression) declared << l.name
                else if (l instanceof TupleExpression) l.expressions.each { if (it instanceof VariableExpression) declared << it.name }
                super.visitDeclarationExpression(e)
            }
            void visitBinaryExpression(BinaryExpression e) {
                if (e.operation.text == '=' && e.leftExpression instanceof VariableExpression) assigned << e.leftExpression.name
                super.visitBinaryExpression(e)
            }
            void visitClosureExpression(ClosureExpression e) {
                e.parameters?.each { declared << it.name }
                super.visitClosureExpression(e)
            }
            void visitForLoop(ForStatement s) {
                if (s.variable) declared << s.variable.name
                super.visitForLoop(s)
            }
        }
        modules.each { module ->
            (module.statementBlock?.statements ?: []).each { it.visit(v) }
            module.classes.findAll { it.isScript() }.each { sc -> sc.methods.each { declared << it.name } }
        }
        (assigned - declared - (_allClassNames ?: [])).findAll {
            it != 'this' && it != 'it' && it != 'super' && (it ==~ /[A-Za-z_\$][A-Za-z0-9_\$]*/)
        } as List
    }

    // @Grab runs at CONVERSION and loads the grabbed jar's global AST transforms, so transpiling
    // an untrusted source would run its code. Transpiling never needs a dependency. GrabIsInertSpec.
    private static final Set NO_GRAB = ['groovy.grape.GrabAnnotationTransformation'] as Set

    private ModuleNode parseToAst(String src) {
        def config = new CompilerConfiguration()
        config.disabledGlobalASTTransformations = NO_GRAB
        def cu = new CompilationUnit(config)
        cu.addSource('dymicoScriptV4.groovy', src)
        cu.compile(Phases.CONVERSION)
        cu.ast.modules[0]
    }

    /**
     * Parse the bundle, one unit per SOURCE FILE when the caller supplies them.
     *
     * Groovy's parse is superlinear in source size: the TBW bundle costs 6332ms as one
     * 862 KB unit, 3270ms as its 88 files parsed one after another, and 1562ms across 8
     * threads. The files are independent at CONVERSION phase -- nothing resolves across
     * them, because superclasses and members are matched by NAME against the bundle's
     * ClassNodes -- so they parse in parallel and the emitted JS is unchanged.
     *
     * Each module records the bundle line its own line 1 sits on: assembleV4Parts joins as
     * '\n' + part + '\n', so part i starts two lines after part i-1 ends.
     */
    private List parseModules(String src, List parts) {
        _offsetByModule = null
        if (parts == null || parts.size() < 2) return [parseToAst(src)]

        def offsets = []
        int start = 2
        parts.each { p ->
            offsets << (start - 1)
            start += p.toString().count('\n') + 2
        }

        def pool = java.util.concurrent.Executors.newFixedThreadPool(
            Math.max(2, Math.min(8, Runtime.runtime.availableProcessors())))
        try {
            def futures = parts.collect { p ->
                pool.submit({ parseToAst(p.toString()) } as java.util.concurrent.Callable)
            }
            def mods = []
            futures.each { f ->
                // Unwrap, so a syntax error still reports as itself rather than as an
                // ExecutionException wrapper with no source location in it.
                try { mods << f.get() }
                catch (java.util.concurrent.ExecutionException ee) { throw (ee.cause ?: ee) }
            }
            _offsetByModule = new IdentityHashMap()
            mods.eachWithIndex { m, i -> _offsetByModule.put(m, offsets[i]) }
            return mods
        } finally {
            pool.shutdownNow()
        }
    }

    /**
     * A module's script-body statements, without a synthetic trailing `return null`.
     *
     * Groovy gives a file whose body is only class declarations a script class whose whole
     * body is that return, carrying line -1. Parsed as one bundle it can only ever land at
     * the very end; parsed per file it lands mid-bundle, where a top-level `return` is not
     * valid JS. User code always carries a real line number, so the line is what tells the
     * two apart.
     */
    private List scriptStatements(def mod) {
        def sts = mod.statementBlock?.statements ?: []
        if (sts && sts[-1] instanceof ReturnStatement && sts[-1].lineNumber < 0) {
            def e = sts[-1].expression
            if (e instanceof ConstantExpression && e.value == null) return sts[0..<(sts.size() - 1)]
        }
        sts
    }

    /** Bundle line offset of a module (0 when the bundle was parsed as one unit). */
    private int offsetOfModule(def mod) {
        if (_offsetByModule == null || mod == null) return 0
        (_offsetByModule.get(mod) ?: 0) as int
    }

    /** Point line mapping and @GsNative extraction at the module this node came from. */
    private void useModuleOf(ClassNode cn) {
        _lineOffset = (cn == null) ? 0 : offsetOfModule(cn.module)
    }

    /** Inner classes (Outer$Inner) are flattened to their simple name, grooscript-style. */
    private String simpleClassName(ClassNode cn) { simpleTypeName(cn.nameWithoutPackage) }

    private String simpleTypeName(String n) {
        if (n == null) return null
        int i = n.lastIndexOf('$')
        i >= 0 ? n.substring(i + 1) : n
    }

    // =====================================================================
    // Emit: preamble -- the D$ dispatch runtime (no gs.*; iOS 13.0-safe)
    // =====================================================================

    private void emitPreamble() {
        RUNTIME_D.split('\n').each { line(it) }
    }

    /*
     * Dispatch rule inside collection helpers: Array -> our impl; string -> our impl;
     * plain object (constructor===Object) -> Map semantics; anything else with an own
     * callable of that name (moment, Set, user classes) -> its own method.
     * Predicates are wrapped in Groovy truth. Closure arity picks (k,v) vs (entry) on maps
     * and extractor vs comparator on sort/min/max/unique.
     */
    private static final String RUNTIME_D = '''\
// DymicoScript v4m2 runtime (no grooscript gs.*; iOS 13.0 / old-WebView safe)
var D$ = (typeof D$ !== 'undefined') ? D$ : (function(){
  var isArr = Array.isArray;
  function isPlain(x){ if (x == null || typeof x !== 'object') return false;
    var p = Object.getPrototypeOf(x); return p === Object.prototype || p === null; }
  function truthy(x){ if (x == null) return false; if (isArr(x)) return x.length > 0;
    if (typeof x === 'string') return x.length > 0; if (typeof x === 'number') return x !== 0;
    if (isPlain(x)) return Object.keys(x).length > 0;
    // An EMPTY collection is falsey in Groovy, and `as Set` / new HashSet() are real JS
    // Sets, which are neither arrays nor plain objects -- so an empty one read TRUE [v4m58].
    if (typeof Set !== 'undefined' && (x instanceof Set || x instanceof Map)) return x.size > 0;
    return !!x; }
  function eq(a,b){ if (a === b) return true; if (a == null || b == null) return a == b;
    // A Set is UNORDERED, and JSON.stringify renders EVERY Set as {} -- so the structural
    // branch below made ([1] as Set) == ([2] as Set) true. Compare membership [v4m58].
    if (typeof Set !== 'undefined' && (a instanceof Set || b instanceof Set)) {
      if (!(a instanceof Set) || !(b instanceof Set) || a.size !== b.size) return false;
      var same = true; a.forEach(function(v){ if (same && !b.has(v)) same = false; }); return same; }
    if (typeof a === 'object' && typeof b === 'object') { try { return JSON.stringify(a) === JSON.stringify(b); } catch(e) { return false; } }
    return a == b; }
  function cmp(a,b){ if (a == null && b == null) return 0; if (a == null) return -1; if (b == null) return 1;
    return a < b ? -1 : (a > b ? 1 : 0); }
  function entries(m){ var r = [], k; for (k in m) if (Object.prototype.hasOwnProperty.call(m, k)) r.push({key: k, value: m[k]}); return r; }
  function callE(f, e, i){ return f.length >= 2 ? f(e.key, e.value, i) : f(e, i); }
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
  function gp(o,p){ if (o == null) return null;
    // Groovy IMPLICIT SPREAD: list.foo means list*.foo. A REAL List property still wins --
    // [1,2].size is 2, not [null,null] -- but a METHOD name does not ([[a:1]].keySet is
    // [null] in real Groovy). A missing key on an element yields null, so
    // [[a:1],[b:2]].a is [1, null], and it chains: [[a:[b:1]]].a.b is [1] [v4m43].
    if (isArr(o)) { if (p === 'size') return o.length;
      var _av = o[p]; if (_av !== undefined) return _av;
      return o.map(function(_e){ return _e == null ? null : gp(_e, p); }); }
    if (typeof o === 'object' && !isArr(o) && !isPlain(o) && typeof o.getProperty === 'function') return o.getProperty(p);
    var v = o[p];
    // Groovy reads a property THROUGH ITS GETTER whenever one exists: o.foo IS o.getFoo() /
    // o.isFoo(), and a bare field read only when neither is defined. Preferring the field
    // and falling back to the getter only when it was undefined returned the RAW field for
    // every class carrying both -- a silent wrong answer, never an error [v4m58]. It also
    // keeps working for the no-such-field cases it always handled (Date.time -> getTime(),
    // map.empty -> isEmpty()). Maps (isPlain) and arrays keep key/index semantics, and a
    // non-string key -- subscripts route here too -- can never name a getter.
    if (typeof o === 'object' && !isArr(o) && !isPlain(o) && typeof p === 'string' && p.length > 0) {
      var _gc = p.charAt(0).toUpperCase() + p.slice(1);
      var _gg = o['get' + _gc]; if (typeof _gg === 'function') return _gg.call(o);
      var _gi = o['is' + _gc]; if (typeof _gi === 'function') return _gi.call(o);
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
    return [c]; }
  function str(x){ if (x == null) return 'null'; if (typeof x === 'string') return x;
    if (isArr(x)) { return '[' + x.map(str).join(', ') + ']'; }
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
    toBoolean:1, times:1, capitalize:1, uncapitalize:1 };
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
      if (typeof a === 'number') return a + b;
      if (opOv(a,'plus')) return a.plus(b);
      // Groovy String + collection uses the value's GROOVY toString: "x" + [a:1] is "x[a:1]"
      // and "x" + [1,null] is "x[1, null]" -- NOT "x[object Object]" and "x1,". str() has
      // always rendered both correctly; it simply never saw them, because this line
      // concatenated first and handed str() a finished string. GString interpolation went
      // through str() directly and was right all along, so the two spellings disagreed:
      // "v:${m}" was correct while "v:" + m was not [v4m42]. Found via the Company product,
      // whose auth diagnostics log a map. Numbers/booleans/null keep the raw JS path so
      // "a" + null stays "anull"; Dates and gs maps fall to str's String(x) tail unchanged.
      if (typeof a === 'string') return a + ((b == null || typeof b !== 'object') ? b : str(b));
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
      if (typeof a === 'number' && typeof b === 'number') return a - b;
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
      if (typeof a === 'number' && typeof b === 'number') return a * b;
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
      if (n === 'with' && typeof x === 'function') return x(o);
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
        // NOTE: the runtime lives in a Groovy triple-single-quoted String, which PROCESSES
        // backslash escapes -- every regex here must DOUBLE its backslashes (see the tokenize
        // helper) or the emitted JS gets a real newline inside the literal and the WHOLE
        // runtime fails to parse. Never write a triple quote in these comments either: it
        // ENDS the string and the rest is parsed as Groovy [v4m37, cost two broken saves].
        if (n === 'readLines') { var b = o.replace(/(\\r\\n|\\r|\\n)$/, '');
          return b === '' ? [] : b.split(/\\r\\n|\\r|\\n/); }
        if (n === 'multiply') return D.multiply(o, x);
        if (n === 'minus') return D.minus(o, x);
        // [v4m43] Groovy String GDK missing from JS strings.
        if (n === 'isInteger') return /^[+-]?[0-9]+$/.test(o.trim());
        if (n === 'equalsIgnoreCase') return typeof x === 'string' && o.toLowerCase() === x.toLowerCase();
        if (n === 'replaceFirst') return o.replace(x instanceof RegExp ? x : new RegExp(x), y);
        if (n === 'toList') return o.split('');
        if (n === 'matches') { var mr = x instanceof RegExp ? x : new RegExp(x);
          var mm = o.match(new RegExp('^(?:' + mr.source + ')$')); return mm !== null; }
        if (n === 'eachLine') { o.split(/\\r\\n|\\r|\\n/).forEach(function(ln, li){
          x.length >= 2 ? x(ln, li) : x(ln); }); return o; }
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
        if (n === 'intersect') { var it0 = x || []; return o.filter(function(v){
          return it0.some(function(w){ return D.eq(v,w); }); }); }
        if (n === 'disjoint') { var dj = x || []; return !o.some(function(v){
          return dj.some(function(w){ return D.eq(v,w); }); }); }
        if (n === 'swap') { var sw = o.slice(), tv = sw[x]; sw[x] = sw[y]; sw[y] = tv; return sw; }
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
          o.forEach(function(v){ var pr = x ? x(v) : v;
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
        if (n === 'get') { var gv = o[x]; return gv === undefined ? (y !== undefined ? y : null) : gv; }
        if (n === 'put') { var pv = o[x]; o[x] = y; return pv === undefined ? null : pv; }
        if (n === 'containsValue') return Object.keys(o).some(function(k){ return D.eq(o[k], x); });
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
    fs: function(n, dyn, own, lex){ var v;
      try { if (dyn != null && dyn !== globalThis) { v = dyn[n]; if (v !== undefined) return v; } } catch (e1) {}
      try { if (own != null && own !== dyn) { v = own[n]; if (v !== undefined) return v; } } catch (e2) {}
      try { v = lex(); } catch (e3) { v = undefined; }
      return v === undefined ? null : v; },
    pset: function(o,p,v){ if (o == null) return v;
      if (typeof o === 'object' && !isArr(o) && !isPlain(o) && typeof o.setProperty === 'function') { o.setProperty(p, v); return v; }
      o[p] = v; return v; },
    mc: function(o,n,a){ if (o == null) return null;
      // Groovy Date.parse(pattern, text). `Date` is NOT a ClassExpression at CONVERSION phase,
      // so this arrives as D$.mc(Date,'parse',[...]) -- and JS Date.parse IS a real function,
      // so own-method-first below would take it and silently ignore the 2nd arg (-> NaN).
      // Must be intercepted BEFORE that branch [v4m37].
      if (o === Date && n === 'parse' && a && a.length >= 2) return D.dparse(a[0], a[1]);
      if (o === String && n === 'format' && a && a.length) return D.fmt(a[0], a.slice(1));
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
        if (n === 'split' && a.length === 2 && typeof a[1] === 'number') {
          var lim = a[1], parts = o.split(a[0]);
          if (lim > 0 && parts.length > lim) {
            var keep = parts.slice(0, lim - 1);
            keep.push(parts.slice(lim - 1).join(typeof a[0] === 'string' ? a[0] : ''));
            return keep; }
          return parts; }
      }
      var f = o[n]; if (typeof f === 'function') return f.apply(o, a);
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
      if (typeof Set !== 'undefined' && o instanceof Set) return D.mc(Array.from(o), n, a);
      throw new TypeError('No method ' + n + ' on ' + (o && o.constructor ? o.constructor.name : typeof o)); },
    // Groovy subscript [v4m43]: NEGATIVE indices count from the end ('hello'[-1] is 'o',
    // [1,2,3][-1] is 3) and an index LIST gathers ([1,2,3,4][[0,2]] is [1, 3]). Raw JS
    // c[-1] is undefined, so both were silently wrong rather than loud.
    // `as List` coercion: a string explodes to characters, a Set/array copies [v4m43].
    // String.format / sprintf subset: %s %d %f %x %% with - 0 width and .precision.
    // Covers the conversions that actually appear in app code; anything else is left as
    // written rather than guessed at [v4m45].
    fmt: function(f, args){ var i = 0;
      return String(f).replace(/%(-)?(0)?([0-9]+)?(?:\\.([0-9]+))?([sdfx%])/g,
        function(m, left, zero, width, prec, conv){
          if (conv === '%') return '%';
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
    getAt: function(c,i){ if (c == null) return null;
      if (isArr(i) && (isArr(c) || typeof c === 'string')) return i.map(function(j){ return D.getAt(c, j); });
      if (typeof i === 'number') {
        if (typeof c === 'string') { var si = i < 0 ? c.length + i : i; return c.charAt(si); }
        if (isArr(c)) { var ai = i < 0 ? c.length + i : i; var av = c[ai]; return av === undefined ? null : av; }
      }
      var v = c[i]; return v === undefined ? null : v; },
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
      for (var p = Object.getPrototypeOf(o); p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
        Object.getOwnPropertyNames(p).forEach(function(n){
          if (n === 'constructor' || n.indexOf('$gs') === 0 || Object.prototype.hasOwnProperty.call(o, n)) return;
          var d = Object.getOwnPropertyDescriptor(p, n);
          if (d && typeof d.value === 'function') o[n] = d.value.bind(o);
        });
      }
      return o; },
    // ('a'..'c') is a CHARACTER range in Groovy; comparing/incrementing the strings
    // directly yielded just ['a'] [v4m45].
    range: function(a,b,incl){
      if (typeof a === 'string' && typeof b === 'string' && a.length === 1 && b.length === 1) {
        var ca = a.charCodeAt(0), cb = b.charCodeAt(0), cr = [], k;
        if (ca <= cb) { for (k = ca; incl ? k <= cb : k < cb; k++) cr.push(String.fromCharCode(k)); }
        else { for (k = ca; incl ? k >= cb : k > cb; k--) cr.push(String.fromCharCode(k)); }
        return cr; }
      var r=[],i; if (a<=b){ for(i=a; incl? i<=b : i<b; i++) r.push(i); }
      else { for(i=a; incl? i>=b : i>b; i--) r.push(i); } return r; },
    iter: function(c){ if (c == null) return []; if (isArr(c)) return c;
      if (typeof c === 'string') return c.split('');
      if (isPlain(c)) return entries(c);
      if (typeof c.forEach === 'function') { var r = []; c.forEach(function(v){ r.push(v); }); return r; }
      return [c]; },
    div: function(a,b){ if (typeof a === 'number') return a / b;
      if (opOv(a,'div')) return a.div(b); return a / b; },
    mod: function(a,b){ if (typeof a === 'number') return a % b;
      if (opOv(a,'mod')) return a.mod(b); return a % b; },
    rightShift: function(a,b){ if (typeof a === 'number') return a >> b;
      if (opOv(a,'rightShift')) return a.rightShift(b); return a >> b; },
    leftShift: function(l,r){ if (opOv(l,'leftShift')) return l.leftShift(r);
      if (isArr(l)) { l.push(r); return l; }
      if (l instanceof Set) { l.add(r); return l; }
      if (typeof l === 'string') return l + r; if (l && typeof l === 'object') { Object.assign(l,r); return l; } return l; },
    isIn: function(x,c){ if (c == null) return false; if (isArr(c)) return c.some(function(v){ return eq(v,x); });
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
    enumOf: function(C, names){
      var vals = [];
      names.forEach(function(n, i){
        var e = Object.create(C.prototype);
        if (typeof e.$gsBind === 'function') { try { e.$gsBind(); } catch (ignore) {} }
        e.name = function(){ return n; };
        e.ordinal = function(){ return i; };
        e.toString = function(){ return n; };
        C[n] = e; vals.push(e);
      });
      C.values = function(){ return vals.slice(); };
      C.valueOf = function(n){ return C[n]; };
      return C; },
    isa: function(x,t,ctor){ switch(t){
      case 'String': case 'GString': case 'CharSequence': return typeof x === 'string';
      case 'Integer': case 'Long': case 'Short': case 'Byte': case 'Float': case 'Double':
      case 'Number': case 'BigDecimal': case 'BigInteger': return typeof x === 'number';
      case 'Boolean': return typeof x === 'boolean';
      case 'List': case 'ArrayList': return isArr(x);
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
        return false; } },
    size: function(x){ if (x == null) return null; if (own(x,'size')) return ownCall(x,'size',arguments);
      if (typeof x === 'string' || isArr(x)) return x.length;
      if (x instanceof Set || x instanceof Map) return x.size;
      if (typeof x === 'object') return Object.keys(x).length; return 0; },
    each: function(c,f){ if (c == null) return c; if (own(c,'each')) return ownCall(c,'each',arguments);
      if (isArr(c) || typeof c === 'string') { toArr(c).forEach(function(v,i){ f(v,i); }); return c; }
      if (isPlain(c)) { entries(c).forEach(function(e,i){ callE(f,e,i); }); return c; }
      if (typeof c.forEach === 'function') { c.forEach(f); return c; } return c; },
    eachWithIndex: function(c,f){ if (c == null) return c;
      if (isArr(c) || typeof c === 'string') { toArr(c).forEach(function(v,i){ f(v,i); }); return c; }
      if (isPlain(c)) { entries(c).forEach(function(e,i){ f.length >= 3 ? f(e.key,e.value,i) : f(e,i); }); return c; }
      if (own(c,'eachWithIndex')) return ownCall(c,'eachWithIndex',arguments); return c; },
    collect: function(c,f){ if (c == null) return []; if (own(c,'collect')) return ownCall(c,'collect',arguments);
      if (isPlain(c)) return entries(c).map(function(e,i){ return callE(f,e,i); });
      return toArr(c).map(function(v,i){ return f(v,i); }); },
    findAll: function(c,f){ if (c == null) return c;
      if (typeof c === 'string' && (f instanceof RegExp || typeof f === 'string')) {
        var g = f instanceof RegExp ? new RegExp(f.source, f.flags.indexOf('g') === -1 ? f.flags + 'g' : f.flags)
                                    : new RegExp(f, 'g');
        return c.match(g) || []; }
      if (own(c,'findAll')) return ownCall(c,'findAll',arguments);
      var p = f ? function(){ return truthy(f.apply(null, arguments)); } : truthy;
      if (isPlain(c)) { var r = {}; entries(c).forEach(function(e){ if (f ? truthy(callE(f,e)) : truthy(e.value)) r[e.key] = e.value; }); return r; }
      return toArr(c).filter(function(v){ return p(v); }); },
    // 'a1b2'.find(/[0-9]/) is regex matching, not collection search -- a RegExp is not
    // callable so the collection path threw 'not a function' [v4m43].
    find: function(c,f){ if (c == null) return null;
      if (!f && isArr(c) && typeof c.index === 'number' && typeof c.input === 'string') return true;  // matcher.find()
      if (typeof c === 'string' && (f instanceof RegExp || typeof f === 'string')) {
        var fm = c.match(f instanceof RegExp ? f : new RegExp(f)); return fm ? fm[0] : null; }
      if (own(c,'find')) return ownCall(c,'find',arguments);
      if (isPlain(c)) { var es = entries(c); for (var i = 0; i < es.length; i++)
        if (f ? truthy(callE(f, es[i])) : truthy(es[i].value)) return es[i]; return null; }
      var a = toArr(c); for (var j = 0; j < a.length; j++) if (f ? truthy(f(a[j])) : truthy(a[j])) return a[j]; return null; },
    any: function(c,f){ if (c == null) return false; if (own(c,'any')) return ownCall(c,'any',arguments);
      if (isPlain(c)) return entries(c).some(function(e){ return truthy(f ? callE(f,e) : e.value); });
      return toArr(c).some(function(v){ return truthy(f ? f(v) : v); }); },
    every: function(c,f){ if (c == null) return true; if (own(c,'every')) return ownCall(c,'every',arguments);
      if (isPlain(c)) return entries(c).every(function(e){ return truthy(f ? callE(f,e) : e.value); });
      return toArr(c).every(function(v){ return truthy(f ? f(v) : v); }); },
    // Groovy: [].sum() is null (NOT 0), and sum(initial) seeds the total -- the second
    // argument is only a closure when it IS one, [1,2].sum(10) is 13 [v4m43].
    sum: function(c,f){ if (c == null) return null; if (own(c,'sum')) return ownCall(c,'sum',arguments);
      var seed, fn = null;
      if (typeof f === 'function') fn = f; else if (f !== undefined) seed = f;
      var a = toArr(c).map(function(v){ return fn ? fn(v) : v; });
      if (!a.length) return seed !== undefined ? seed : null;
      var t = a.reduce(function(x,y){ return x + y; });
      return seed !== undefined ? seed + t : t; },
    // Groovy inject has BOTH arities: inject(seed){a,b->} and inject{a,b->} (first element
    // seeds it). The one-arg form arrived as init=closure, f=undefined -> 'not a function' [v4m43].
    inject: function(c,init,f){ if (c == null) return init;
      if (f === undefined && typeof init === 'function') {
        var a0 = toArr(c); if (!a0.length) return null;
        return a0.slice(1).reduce(function(acc,v){ return init(acc,v); }, a0[0]); }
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
    sort: function(c,f){ if (c == null) return c; if (own(c,'sort')) return ownCall(c,'sort',arguments);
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
    unique: function(c,f){ if (c == null) return c; var a = toArr(c), r = [];
      a.forEach(function(v){ var kv = f ? f(v) : v;
        if (!r.some(function(w){ return eq(f ? f(w) : w, kv); })) r.push(v); });
      if (isArr(c)) { c.length = 0; r.forEach(function(v){ c.push(v); }); return c; }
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
      var a = toArr(c); if (typeof x === 'function') return a.filter(function(v){ return truthy(x(v)); }).length;
      return a.filter(function(v){ return eq(v,x); }).length; },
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
    add: function(c,x){ if (c == null) return false; if (own(c,'add')) return ownCall(c,'add',arguments);
      if (isArr(c)) { c.push(x); return true; } return false; },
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
      if (d == null) return t.split(/\\s+/).filter(function(x){ return x.length > 0; });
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
var toJsArray = (typeof toJsArray !== 'undefined') ? toJsArray : function(x){ return x; };'''

    // =====================================================================
    // Emit: statements
    // =====================================================================

    private void emitStmt(Statement st) {
        if (st == null) return
        if (st.lineNumber > 0) mapLine(st.lineNumber, st.columnNumber)
        switch (st.class.simpleName) {
            case 'BlockStatement':
                st.statements.each { emitStmt(it) }; break
            case 'ExpressionStatement':
                def e = st.expression
                if (e instanceof DeclarationExpression) { line(emitDeclaration(e) + ';') }
                else if (isNativeJsCall(e)) {
                    // grooscript nativeJs("...raw js..."): emit the string argument VERBATIM as code
                    nativeJsRaw(e).split('\n', -1).each { ln -> rawLine(ln) }
                }
                else {
                    def js = emitExpr(e)
                    if (js.startsWith('{')) js = '(' + js + ')'  // bare object-literal stmt parses as a block
                    line(js + ';')
                }
                break
            case 'ReturnStatement':
                line('return ' + emitExpr(st.expression) + ';'); break
            case 'IfStatement':
                emitIf(st); break
            case 'WhileStatement':
                line('while (' + boolExpr(st.booleanExpression.expression) + ') {')
                indent { emitStmt(st.loopBlock) }; line('}'); break
            case 'DoWhileStatement':
                line('do {'); indent { emitStmt(st.loopBlock) }
                line('} while (' + boolExpr(st.booleanExpression.expression) + ');'); break
            case 'ForStatement':
                emitFor(st); break
            case 'TryCatchStatement':
                emitTryCatch(st); break
            case 'ThrowStatement':
                line('throw ' + emitExpr(st.expression) + ';'); break
            case 'BreakStatement': line('break;'); break
            case 'ContinueStatement': line('continue;'); break
            case 'SwitchStatement':
                emitSwitch(st); break
            case 'AssertStatement':
                // Name the SOURCE line. Groovy prints the whole power-assert tree; a bare
                // "Assertion failed" out of a 40-assert file names nothing, and the JS line
                // number does not survive the test runner's wrapper [v4m52].
                line('if (!D$.truthy(' + emitExpr(st.booleanExpression.expression) +
                     ')) throw new Error("Assertion failed at line ' + (st.lineNumber ?: 0) + '");'); break
            case 'EmptyStatement': break
            default:
                line('/* TODO-stmt: ' + st.class.simpleName + ' */')
        }
    }

    private void emitIf(IfStatement st) {
        line('if (' + boolExpr(st.booleanExpression.expression) + ') {')
        indent { emitStmt(st.ifBlock) }
        def eb = st.elseBlock
        if (eb != null && !(eb instanceof EmptyStatement)) {
            if (eb instanceof IfStatement) { line('} else'); emitElseIf(eb) }
            else { line('} else {'); indent { emitStmt(eb) }; line('}') }
        } else { line('}') }
    }

    private void emitElseIf(IfStatement st) {
        line('if (' + boolExpr(st.booleanExpression.expression) + ') {')
        indent { emitStmt(st.ifBlock) }
        def eb = st.elseBlock
        if (eb != null && !(eb instanceof EmptyStatement)) {
            if (eb instanceof IfStatement) { line('} else'); emitElseIf(eb) }
            else { line('} else {'); indent { emitStmt(eb) }; line('}') }
        } else { line('}') }
    }

    private void emitFor(ForStatement st) {
        def coll = st.collectionExpression
        if (coll instanceof ClosureListExpression) {
            // C-style for(init; cond; update)
            def parts = coll.expressions
            def init = parts[0] instanceof DeclarationExpression ? emitDeclaration(parts[0]) : emitExpr(parts[0])
            def cond = boolExpr(parts[1])
            def upd = emitExpr(parts[2])
            line("for (${init}; ${cond}; ${upd}) {".toString())
        } else {
            // for (x in coll): D$.iter normalises Array/String/Map(entries)/iterable receivers
            def v = st.variable.name
            def savedLocals = _curLocals
            _curLocals = (((_curLocals ?: ([] as Set)) as Set) + ([v] as Set)) as Set
            // for-in var must be `let`: Groovy allows reassigning the loop variable
            // in the body (e.g. `for (d in id) { d = +d }` in RootComponent.ruleValidRsaId);
            // a `const` loop var throws "Assignment to constant variable" at runtime.
            line("for (let ${v} of D\$.iter(${emitExpr(coll)})) {".toString())
            indent { emitStmt(st.loopBlock) }
            line('}')
            _curLocals = savedLocals
            return
        }
        indent { emitStmt(st.loopBlock) }
        line('}')
    }

    private void emitTryCatch(TryCatchStatement st) {
        line('try {')
        indent { emitStmt(st.tryStatement) }
        st.catchStatements.each { cs ->
            line('} catch (' + cs.variable.name + ') {')
            indent { emitStmt(cs.code) }
        }
        def fin = st.finallyStatement
        if (fin != null && !(fin instanceof EmptyStatement)) {
            line('} finally {'); indent { emitStmt(fin) }
        }
        line('}')
    }

    private void emitSwitch(SwitchStatement st) {
        line('switch (' + emitExpr(st.expression) + ') {')
        indent {
            st.caseStatements.each { cs ->
                line('case ' + emitExpr(cs.expression) + ':')
                indent { emitStmt(cs.code) }
            }
            if (st.defaultStatement && !(st.defaultStatement instanceof EmptyStatement)) {
                line('default:')
                indent { emitStmt(st.defaultStatement) }
            }
        }
        line('}')
    }

    // =====================================================================
    // Emit: expressions
    // =====================================================================

    private String emitExpr(Expression e) {
        if (e == null) return 'undefined'
        switch (e.class.simpleName) {
            case 'ConstantExpression':      return emitConst(e)
            case 'VariableExpression':      return emitVar(e)
            case 'DeclarationExpression':   return emitDeclaration(e)
            case 'BinaryExpression':        return emitBinary(e)
            case 'MethodCallExpression':    return emitMethodCall(e)
            case 'StaticMethodCallExpression': return simpleTypeName(e.ownerType.nameWithoutPackage) + '.' + e.method + '(' + emitArgs(e.arguments) + ')'
            case 'PropertyExpression':      return emitProperty(e)
            case 'AttributeExpression':     return emitProperty(e)
            case 'ClosureExpression':       return emitClosure(e)
            case 'LambdaExpression':        return emitClosure(e)
            case 'ListExpression':          return '[' + e.expressions.collect { emitExpr(it) }.join(', ') + ']'
            case 'MapExpression':           return emitMap(e)
            case 'NamedArgumentListExpression': return emitMap(e)
            case 'ConstructorCallExpression': return emitCtorCall(e)
            case 'GStringExpression':       return emitGString(e)
            case 'TernaryExpression':
                if (e instanceof ElvisOperatorExpression) {
                    return "((_e)=>D\$.truthy(_e)?_e:${emitExpr(e.falseExpression)})(${emitExpr(e.booleanExpression.expression)})".toString()
                }
                return '(' + boolExpr(e.booleanExpression.expression) + ' ? ' + emitExpr(e.trueExpression) + ' : ' + emitExpr(e.falseExpression) + ')'
            case 'ElvisOperatorExpression':
                return "((_e)=>D\$.truthy(_e)?_e:${emitExpr(e.falseExpression)})(${emitExpr(e.trueExpression)})".toString()
            case 'NotExpression':           return '!D$.truthy(' + emitExpr(e.expression) + ')'
            case 'BooleanExpression':       return emitExpr(e.expression)
            case 'CastExpression':
                // `x as Set` is a REAL JS Set -- the same value `new HashSet()` already
                // produced. A deduped Array made the two spellings disagree: `([] as Set)
                // << 'x' << 'x'` had size 2 [v4m58]. `'abc' as List` must still explode to
                // chars; dropping the cast made ([1,2,2] as Set) still [1, 2, 2] [v4m43].
                def _ctn = e.type?.nameWithoutPackage
                if (_ctn == 'Set' || _ctn == 'LinkedHashSet' || _ctn == 'HashSet' || _ctn == 'TreeSet')
                    return "new Set(D\$.asList(${emitExpr(e.expression)}))".toString()
                if (_ctn == 'List' || _ctn == 'ArrayList' || _ctn == 'Collection')
                    return "D\$.asList(${emitExpr(e.expression)})".toString()
                return emitExpr(e.expression)
            // Parenthesise the OPERAND. `-(-5)` emitted `(--5)`, which JS reads as the
            // decrement operator -> SyntaxError -- and one SyntaxError anywhere takes the
            // WHOLE bundle down, not just its own statement [v4m52].
            case 'UnaryMinusExpression':    return '(-(' + emitExpr(e.expression) + '))'
            case 'UnaryPlusExpression':     return '(+(' + emitExpr(e.expression) + '))'
            case 'BitwiseNegationExpression': return 'new RegExp(' + emitExpr(e.expression) + ')'  // ~/regex/ -> RegExp
            case 'PostfixExpression':       return emitIncDec(e.expression, e.operation.text, false)
            case 'PrefixExpression':        return emitIncDec(e.expression, e.operation.text, true)
            case 'RangeExpression':         return "D\$.range(${emitExpr(e.from)}, ${emitExpr(e.to)}, ${e.inclusive})".toString()
            case 'SpreadExpression':        return '...' + emitExpr(e.expression)
            case 'ClassExpression':         return simpleTypeName(e.type.nameWithoutPackage)
            case 'ArgumentListExpression':  return e.expressions.collect { emitExpr(it) }.join(', ')
            // .& method pointer AND :: method reference (Groovy 3) -> bound function ref.
            // (Unbound instance refs like `String::toUpperCase` resolve to a static lookup and
            //  won't work -- use a closure `{ it.method() }` for those; see the feature doc.)
            case 'MethodPointerExpression':
            case 'MethodReferenceExpression': return "((..._a)=>(${emitExpr(e.expression)})[${emitExpr(e.methodName)}](..._a))".toString()
            default:                        return '/*TODO-expr:' + e.class.simpleName + '*/ undefined'
        }
    }

    private String emitConst(ConstantExpression e) {
        def v = e.value
        if (v == null) return 'null'
        if (v instanceof String) return jsStr(v)
        if (v instanceof Boolean) return v.toString()
        if (v instanceof Number) return v.toString()
        return jsStr(v.toString())
    }

    private String emitVar(VariableExpression e) {
        def n = e.name
        // In closures, `this` is DYNAMIC when the caller rebinds it (Vue hooks) but falls
        // back to the lexical owner on plain calls -- grooscript's exact behavior.
        if (n == 'this') return _inClosure > 0 ? '_this$' : 'this'
        if (n == 'super' || n == 'it') return n
        if (_curLocals && _curLocals.contains(n)) return n
        if (_curStaticFields && _curStaticFields.contains(n)) return _curClassName + '.' + n
        // static context (static methods/inits): instance fields are NOT in scope -- Groovy
        // resolves such names to outer/global bindings (e.g. the global `session`)
        if (!_inStatic && _curFields && _curFields.contains(n)) return selfRef() + '.' + n
        // Bare method reference used as a VALUE (e.g. `vue.scope.logout = logout`): grooscript
        // binds it to the receiver. Instance methods are per-instance closures on selfRef();
        // static methods live on the class. (Method CALLS are handled in emitMethodCall.)
        if (!_inStatic && _curMethods && _curMethods.contains(n)) return selfRef() + '.' + n
        if (_curStaticMethods && _curStaticMethods.contains(n)) return _curClassName + '.' + n
        // Unknown bare name inside an instance method: grooscript emits gs.fs(name, this,
        // gSobject) -- dynamic this first (Vue proxy exposes scope data: AdminAuthComponent's
        // `if (allowRegistration)`), then owner, then global. Raw identifiers here are a
        // ReferenceError time bomb. Never for assignment targets (invalid LHS) or class names.
        if (!_varTarget && !_inStatic && _curClassName && !(_allClassNames?.contains(n))) {
            def dyn = _inClosure > 0 ? '_this$' : 'this'
            return "D\$.fs(${jsStr(n)}, ${dyn}, ${selfRef()}, ()=>${n})".toString()
        }
        return n
    }

    /** Emit a bare-variable ASSIGNMENT TARGET: same resolution as emitVar but never D$.fs. */
    private String emitVarTarget(Expression e) {
        _varTarget = true
        try { return emitExpr(e) } finally { _varTarget = false }
    }

    /**
     * Inside user closures, implicit field/method access resolves to the lexical OWNER
     * (grooscript captures gSobject), while explicit `this` stays DYNAMIC (Vue hooks rely
     * on it: beforeCreate = { self = this }). Methods capture `const _self = this;`.
     */
    private String selfRef() { _inClosure > 0 ? '_self' : 'this' }

    private String emitDeclaration(DeclarationExpression e) {
        def left = e.leftExpression
        if (left instanceof ArgumentListExpression || left instanceof TupleExpression) {
            def names = left.expressions.collect { it instanceof VariableExpression ? it.name : emitExpr(it) }
            names.each { if (_curLocals != null) _curLocals << it }
            return 'let [' + names.join(', ') + '] = ' + emitExpr(e.rightExpression)
        }
        def name = left instanceof VariableExpression ? left.name : emitExpr(left)
        if (_curLocals != null && left instanceof VariableExpression) _curLocals << name
        def rhs = e.rightExpression
        if (rhs instanceof EmptyExpression || rhs == null) return 'let ' + name
        return 'let ' + name + ' = ' + emitExpr(rhs)
    }

    private String emitBinary(BinaryExpression e) {
        def op = isIndex(e) ? '[' : e.operation.text
        def l = e.leftExpression
        def r = e.rightExpression
        if (op == '[') {
            if (r instanceof RangeExpression) {
                return "D\$.getAtRange(${emitExpr(l)}, ${emitExpr(r.from)}, ${emitExpr(r.to)}, ${r.inclusive})".toString()
            }
            def idx = emitExpr(r)
            if (e.safe) return "D\$.sp(${emitExpr(l)}, ${idx})".toString()
            // ALL subscripts route through getAt [v4m45]: besides negative and list indices,
            // Groovy has no `undefined`, so an out-of-range read must come back null --
            // [1,2][9] is null, and the raw fast path could only ever give undefined, which
            // then renders as the string "undefined" the moment it is concatenated.
            return "D\$.getAt(${emitExpr(l)}, ${idx})".toString()
        }
        if (op == '=') {
            // property WRITES on dynamic objects (Session, o broker) route via setProperty
            if (l instanceof PropertyExpression && !l.safe && !l.spreadSafe &&
                l.property instanceof ConstantExpression && l.propertyAsString != null &&
                !(l.propertyAsString in ['metaClass','class']) && !isDirectReceiver(l.objectExpression)) {
                return "D\$.pset(${emitExpr(l.objectExpression)}, ${jsStr(l.propertyAsString)}, ${emitExpr(r)})".toString()
            }
            // `this.metaClass = mc` is a WRITE, so the READ rewrites (metaClass ->
            // D$.metaClass(o), class -> D$.cls(o)) must not fire in lvalue position: the
            // emitted `D$.metaClass(this) = mc` is a SyntaxError that kills the whole
            // bundle. The pset branch above already skips these two names [v4m52].
            if (l instanceof PropertyExpression && !l.safe && !l.spreadSafe &&
                l.property instanceof ConstantExpression && (l.propertyAsString in ['metaClass','class'])) {
                return emitExpr(l.objectExpression) + '.' + l.propertyAsString + ' = ' + emitExpr(r)
            }
            // Subscript lvalue: reads go through D$.getAt, but an assignment TARGET must
            // stay raw -- D$.getAt(m, k) = v does not parse [v4m46].
            if (l instanceof BinaryExpression && isIndex(l)) {
                return emitExpr(l.leftExpression) + '[' + emitExpr(l.rightExpression) + '] = ' + emitExpr(r)
            }
            // Safe-navigation LVALUE: `a?.b = v` is legal Groovy and assigns only when a is
            // non-null. isDynPropLvalue deliberately excludes safe reads, so this fell through
            // to the raw fallback and emitted `D$.sp(a, 'b') = v` -- "invalid assignment
            // left-hand side". Villas-and-Hotels does `scope.organisation?._id = ...` [v4m49].
            if (l instanceof PropertyExpression && l.safe && !l.spreadSafe &&
                l.property instanceof ConstantExpression && l.propertyAsString != null) {
                def sp = jsStr(l.propertyAsString)
                return "((_o,_v)=>{ if (_o != null) D\$.pset(_o, ${sp}, _v); return _v; })(${emitExpr(l.objectExpression)}, ${emitExpr(r)})".toString()
            }
            if (l instanceof VariableExpression) return emitVarTarget(l) + ' = ' + emitExpr(r)
            return emitExpr(l) + ' = ' + emitExpr(r)
        }
        if (op in ['+=','-=','*=','/=','%=']) {
            // + - * carry Groovy semantics (Date/String/List) -> route through the helpers;
            // / and % stay raw JS [v4m37].
            def helper = (op == '+=') ? 'plus' : ((op == '-=') ? 'minus' : ((op == '*=') ? 'multiply' : null))
            // compound assign on a DYNAMIC property lvalue: D$.gp(o,p) += v is an invalid
            // assignment target -> desugar to single-eval gp/pset
            if (isDynPropLvalue(l)) {
                def p = jsStr(l.propertyAsString)
                if (helper) {
                    return "((_o)=>D\$.pset(_o, ${p}, D\$.${helper}(D\$.gp(_o, ${p}), (${emitExpr(r)}))))(${emitExpr(l.objectExpression)})".toString()
                }
                return "((_o)=>D\$.pset(_o, ${p}, D\$.gp(_o, ${p}) ${op[0]} (${emitExpr(r)})))(${emitExpr(l.objectExpression)})".toString()
            }
            // Compound assign on a SUBSCRIPT lvalue. REGRESSION FROM v4m45: routing every
            // subscript READ through D$.getAt meant `totals[i] += n` emitted
            // `D$.getAt(totals, i) += n` -- "invalid assignment left-hand side". The plain `=`
            // case was fixed then; this one was not, and no Coldwatch/Company file uses
            // `list[i] +=`, so only the Villas-and-Hotels corpus exposed it [v4m48].
            // Single-eval of both receiver and key, same shape as the dynamic-property case.
            if (l instanceof BinaryExpression && isIndex(l)) {
                def _recv = emitExpr(l.leftExpression)
                def _key = emitExpr(l.rightExpression)
                if (helper) {
                    return "((_o,_k)=>_o[_k] = D\$.${helper}(D\$.getAt(_o, _k), (${emitExpr(r)})))(${_recv}, ${_key})".toString()
                }
                return "((_o,_k)=>_o[_k] = D\$.getAt(_o, _k) ${op[0]} (${emitExpr(r)}))(${_recv}, ${_key})".toString()
            }
            // `a?.b += v` -- same safe-navigation lvalue trap as plain `=` above [v4m49].
            if (l instanceof PropertyExpression && l.safe && !l.spreadSafe &&
                l.property instanceof ConstantExpression && l.propertyAsString != null) {
                def sp2 = jsStr(l.propertyAsString)
                def rhs = helper ? "D\$.${helper}(D\$.gp(_o, ${sp2}), (${emitExpr(r)}))"
                                 : "D\$.gp(_o, ${sp2}) ${op[0]} (${emitExpr(r)})"
                return "((_o)=>{ if (_o == null) return null; var _v = ${rhs}; D\$.pset(_o, ${sp2}, _v); return _v; })(${emitExpr(l.objectExpression)})".toString()
            }
            if (helper && l instanceof VariableExpression) {
                def t = emitVarTarget(l)
                return "${t} = D\$.${helper}(${t}, ${emitExpr(r)})".toString()
            }
            if (l instanceof VariableExpression) return emitVarTarget(l) + ' ' + op + ' ' + emitExpr(r)
            return emitExpr(l) + ' ' + op + ' ' + emitExpr(r)
        }
        if (op == '?=') {
            // Groovy elvis-assignment `a ?= b` == `a = a ?: b` (Groovy-truth). NOT emitted as
            // `??=` (ES2021, absent until iOS 13.4) -- desugar to a truthy ternary so it stays
            // old-WebView safe. Dynamic-property lvalue routes through gp/pset (single-eval).
            if (isDynPropLvalue(l)) {
                def p = jsStr(l.propertyAsString)
                return "((_o)=>D\$.truthy(D\$.gp(_o, ${p})) ? D\$.gp(_o, ${p}) : D\$.pset(_o, ${p}, ${emitExpr(r)}))(${emitExpr(l.objectExpression)})".toString()
            }
            def t = (l instanceof VariableExpression) ? emitVarTarget(l) : emitExpr(l)
            return "${t} = D\$.truthy(${t}) ? ${t} : ${emitExpr(r)}".toString()
        }
        if (op == '<<') return "D\$.leftShift(${emitExpr(l)}, ${emitExpr(r)})".toString()
        if (op == '+') return "D\$.plus(${emitExpr(l)}, ${emitExpr(r)})".toString()
        if (op == '-') return "D\$.minus(${emitExpr(l)}, ${emitExpr(r)})".toString()
        if (op == '*') return "D\$.multiply(${emitExpr(l)}, ${emitExpr(r)})".toString()
        if (op == '==') return "D\$.eq(${emitExpr(l)}, ${emitExpr(r)})".toString()
        if (op == '!=') return "!D\$.eq(${emitExpr(l)}, ${emitExpr(r)})".toString()
        if (op == '===') return emitExpr(l) + ' === ' + emitExpr(r)
        if (op == '!==') return emitExpr(l) + ' !== ' + emitExpr(r)
        if (op == '<=>') return "D\$.cmp(${emitExpr(l)}, ${emitExpr(r)})".toString()
        if (op == 'in') return "D\$.isIn(${emitExpr(l)}, ${emitExpr(r)})".toString()
        if (op == '!in') return "!D\$.isIn(${emitExpr(l)}, ${emitExpr(r)})".toString()
        if (op == 'instanceof') return emitInstanceOf(l, r, false)
        if (op == '!instanceof') return emitInstanceOf(l, r, true)
        if (op == '?:') return "((_e)=>D\$.truthy(_e)?_e:${emitExpr(r)})(${emitExpr(l)})".toString()
        if (op == '=~') return "(${emitExpr(r)} instanceof RegExp ? ${emitExpr(r)} : new RegExp(${emitExpr(r)})).exec(${emitExpr(l)})".toString()
        if (op == '==~') return "new RegExp('^'+(${emitExpr(r)} instanceof RegExp ? ${emitExpr(r)}.source : ${emitExpr(r)})+'\$').test(${emitExpr(l)})".toString()
        if (op == '**') return "Math.pow(${emitExpr(l)}, ${emitExpr(r)})".toString()
        // Groovy operator overloading on / % >> -- + - * << already route through D$ [v4m55].
        // Each helper fast-paths `typeof a === 'number'`, so plain arithmetic is unaffected.
        if (op == '/') return "D\$.div(${emitExpr(l)}, ${emitExpr(r)})".toString()
        if (op == '%') return "D\$.mod(${emitExpr(l)}, ${emitExpr(r)})".toString()
        if (op == '>>') return "D\$.rightShift(${emitExpr(l)}, ${emitExpr(r)})".toString()
        return '(' + emitExpr(l) + ' ' + op + ' ' + emitExpr(r) + ')'
    }

    /** Groovy instanceof: primitives/collections by runtime shape; user classes natively. */
    private String emitInstanceOf(Expression l, Expression r, boolean negate) {
        def name = (r instanceof ClassExpression) ? simpleTypeName(r.type.nameWithoutPackage) : emitExpr(r)
        def lj = emitExpr(l)
        String test
        if (_traitNames?.contains(name) || _ifaceNames?.contains(name)) {
            // A trait/interface has no JS class to test against -- ask the registry [v4m53].
            test = "D\$.isa(${lj}, ${jsStr(name)})"
        } else if (_allClassNames?.contains(name)) {
            test = "(${lj} instanceof ${name})"
        } else if (name in ['String','GString','CharSequence','Integer','Long','Short','Byte','Float','Double',
                            'Number','BigDecimal','BigInteger','Boolean','List','ArrayList','Collection','Iterable',
                            'Set','HashSet','LinkedHashSet','TreeSet',
                            'Map','HashMap','LinkedHashMap','TreeMap','Closure','Function','Date']) {
            test = "D\$.isa(${lj}, ${jsStr(name)})"
        } else {
            test = "D\$.isa(${lj}, ${jsStr(name)}, (typeof ${name} !== 'undefined' ? ${name} : null))"
        }
        (negate ? '!' : '') + test
    }

    private String emitProperty(PropertyExpression e) {
        def objE = e.objectExpression
        def obj = emitExpr(objE)
        def propE = e.property
        def prop = e.propertyAsString

        // spread-dot: list*.name -> map over elements
        // null elements yield null rather than throwing: [null,[a:1]]*.a is [null, 1] [v4m43]
        if (e.spreadSafe) return prop != null ?
            "((${obj}) || []).map((_x) => D\$.sp(_x, ${jsStr(prop)}))".toString() :
            "((${obj}) || []).map((_x) => D\$.sp(_x, ${emitExpr(propE)}))".toString()

        // dynamic property: this."${name}" -> obj[nameExpr]
        if (prop == null || !(propE instanceof ConstantExpression)) {
            def idx = emitExpr(propE)
            return e.safe ? "D\$.sp(${obj}, ${idx})".toString() : obj + '[' + idx + ']'
        }
        if (prop == 'metaClass') return "D\$.metaClass(${obj})".toString()
        if (prop == 'class') return "D\$.cls(${obj})".toString()
        // Safe-nav (obj?.prop) via D$.sp -- iOS 13.0 WKWebView has no optional chaining.
        if (e.safe) return 'D$.sp(' + obj + ', ' + jsStr(prop) + ')'
        // this/super/class-name receivers: direct (Groovy field semantics inside the class,
        // statics, and no getProperty recursion). Everything else: D$.gp dynamic dispatch,
        // because objects like the o broker and Session intercept reads via getProperty.
        if (isDirectReceiver(e.objectExpression)) return obj + '.' + prop
        return "D\$.gp(${obj}, ${jsStr(prop)})".toString()
    }

    /** Receivers that keep plain JS member access: this/super, and class names (statics). */
    private boolean isDirectReceiver(Expression objE) {
        if (objE instanceof VariableExpression) {
            def n = objE.name
            if (n == 'this' || n == 'super') return true
            if (_allClassNames?.contains(n) && !(_curLocals?.contains(n))) return true
        }
        if (objE instanceof ClassExpression) return true
        false
    }

    /** A non-direct constant-name PropertyExpression lvalue (writes route via D$.pset). */
    private boolean isDynPropLvalue(Expression l) {
        l instanceof PropertyExpression && !l.safe && !l.spreadSafe &&
            l.property instanceof ConstantExpression && l.propertyAsString != null &&
            !(l.propertyAsString in ['metaClass','class']) && !isDirectReceiver(l.objectExpression)
    }

    /** ++/-- with dynamic-property desugaring (D$.gp(o,p)++ is not a valid reference). */
    private String emitIncDec(Expression inner, String opTxt, boolean prefix) {
        if ((opTxt == '++' || opTxt == '--') && isDynPropLvalue(inner)) {
            def p = jsStr(inner.propertyAsString)
            def d = (opTxt == '++') ? '+ 1' : '- 1'
            def ret = prefix ? '_v ' + d : '_v'
            return "((_o)=>{var _v = D\$.gp(_o, ${p}); D\$.pset(_o, ${p}, _v ${d}); return ${ret};})(${emitExpr(inner.objectExpression)})".toString()
        }
        // Same v4m45 regression for ++/--: `list[i]++` became `D$.getAt(list, i)++` [v4m48].
        if ((opTxt == '++' || opTxt == '--') && inner instanceof BinaryExpression &&
            isIndex(inner)) {
            def d = (opTxt == '++') ? '+ 1' : '- 1'
            def ret = prefix ? '_v ' + d : '_v'
            return "((_o,_k)=>{var _v = D\$.getAt(_o, _k); _o[_k] = _v ${d}; return ${ret};})(${emitExpr(inner.leftExpression)}, ${emitExpr(inner.rightExpression)})".toString()
        }
        def tgt = (inner instanceof VariableExpression) ? emitVarTarget(inner) : emitExpr(inner)
        prefix ? (opTxt + tgt) : (tgt + opTxt)
    }

    private String emitClosure(Expression e) {
        def params = e.parameters
        def ps
        def paramNames
        if (params == null) { ps = '()'; paramNames = [] }               // { -> ... } : explicitly no params
        else if (params.length == 0) { ps = '(it)'; paramNames = ['it'] } // { ... } : implicit `it`
        else {
            paramNames = params.collect { it.name }
            ps = '(' + params.collect { p -> p.initialExpression != null ? "${p.name} = ${emitExpr(p.initialExpression)}" : p.name }.join(', ') + ')'
        }
        // Emitted as `function` (NOT arrow): grooscript closures keep DYNAMIC `this` (Vue
        // invokes hooks with its proxy), while implicit field refs resolve via _self.
        def savedLocals = _curLocals
        _curLocals = (((_curLocals ?: ([] as Set)) as Set) + (paramNames as Set)) as Set
        _inClosure++
        def savedAsync = _inAsync
        _inAsync = hasAwait(e.code) ? 1 : 0
        def fk = _inAsync ? 'async function' : 'function'
        try {
            def code = e.code
            def stmts = (code instanceof BlockStatement) ? code.statements : [code]
            def pro = "const _this\$ = (this === undefined || this === globalThis) ? _self : this;"
            if (stmts.size() == 1 && stmts[0] instanceof ExpressionStatement) {
                def bodyJs = emitExpr(stmts[0].expression)
                return fk + ps + ' { ' + pro + ' return ' + bodyJs + '; }'
            }
            def saved = swapBuffer()
            _indentN++
            line(pro)
            stmts.eachWithIndex { st, i ->
                trackLocals(st)
                if (i == stmts.size() - 1 && st instanceof ExpressionStatement && !(st.expression instanceof DeclarationExpression)) {
                    line('return ' + emitExpr(st.expression) + ';')
                } else { emitStmt(st) }
            }
            _indentN--
            def body = restoreBuffer(saved)
            return fk + ps + ' {\n' + body + indentStr() + '}'
        } finally {
            _inClosure--
            _inAsync = savedAsync
            _curLocals = savedLocals
        }
    }

    private String emitMap(MapExpression e) {
        if (e.mapEntryExpressions.isEmpty()) return '{}'
        def entries = e.mapEntryExpressions.collect { ent ->
            def k = ent.keyExpression
            def key
            if (k instanceof ConstantExpression && k.value instanceof String && (k.value ==~ /[A-Za-z_\$][A-Za-z0-9_\$]*/)) key = k.value
            else key = '[' + emitExpr(k) + ']'
            key + ': ' + emitExpr(ent.valueExpression)
        }
        return '{' + entries.join(', ') + '}'
    }

    private String emitCtorCall(ConstructorCallExpression e) {
        def t = simpleTypeName(e.type.nameWithoutPackage)
        if (t == 'ArrayList' || t == 'LinkedList') return '[]'
        if (t == 'HashMap' || t == 'LinkedHashMap' || t == 'TreeMap') return '{}'
        if (t == 'HashSet' || t == 'TreeSet' || t == 'LinkedHashSet') return 'new Set(' + emitArgs(e.arguments) + ')'
        if (t == 'Date') return 'new Date(' + emitArgs(e.arguments) + ')'
        if (t in ['RuntimeException','Exception','IllegalArgumentException','IllegalStateException','Error']) return 'new Error(' + emitArgs(e.arguments) + ')'
        // named-args ctor: new Foo(a: 1) -> assign props after construct
        def args = e.arguments
        if (args instanceof TupleExpression && args.expressions.size() == 1 &&
            args.expressions[0] instanceof NamedArgumentListExpression && _allClassNames?.contains(t)) {
            return "Object.assign(new ${t}(), ${emitExpr(args.expressions[0])})".toString()
        }
        return 'new ' + t + '(' + emitArgs(e.arguments) + ')'
    }

    private String emitGString(GStringExpression e) {
        def sb = new StringBuilder('`')
        def strings = e.strings
        def values = e.values
        strings.eachWithIndex { s, i ->
            sb.append(gstrChunk(s.value?.toString() ?: ''))
            if (i < values.size()) sb.append('${D$.str(' + gstrValue(values[i]) + ')}')
        }
        sb.append('`')
        sb.toString()
    }

    // "${-> x}" is called when the string is built: a JS string cannot stay lazy as Groovy's GString does.
    private String gstrValue(Expression v) {
        v instanceof ClosureExpression && !((ClosureExpression) v).parameters ? '(' + emitExpr(v) + ')()' : emitExpr(v)
    }

    // =====================================================================
    // Emit: method calls (GDK dispatch + generic)
    // =====================================================================

    private String emitMethodCall(MethodCallExpression e) {
        def methodE = e.method
        def objE = e.objectExpression
        // spread-dot CALL: list*.foo() -> map the call over the elements. Only the property
        // form (list*.foo) was handled, so ['a','bb']*.size() called size() on the ARRAY and
        // quietly returned 2 instead of [1, 2] [v4m43].
        if (e.spreadSafe && methodE instanceof ConstantExpression) {
            def sArgs = e.arguments instanceof TupleExpression ? e.arguments.expressions : []
            def sa = sArgs.collect { emitExpr(it) }.join(', ')
            return "((${emitExpr(objE)}) || []).map((_x) => _x == null ? null : D\$.mc(_x, ${jsStr(methodE.value.toString())}, [${sa}]))".toString()
        }
        def isThisImplicit = e.implicitThis || (objE instanceof VariableExpression && objE.name == 'this')
        def args = e.arguments instanceof TupleExpression ? e.arguments.expressions : []
        def argJs = { args.collect { emitExpr(it) }.join(', ') }

        // dynamic method name: obj."${name}"(args) -> D$.mc (o-broker proxies dispatch
        // dynamic names through methodMissing, e.g. o.log."${callName}"(msg))
        if (!(methodE instanceof ConstantExpression)) {
            def obj = emitExpr(objE)
            return "D\$.mc(${obj}, ${emitExpr(methodE)}, [${argJs()}])".toString()
        }
        def method = e.methodAsString

        // Raw-JS `function(){...}` idiom: Groovy parses it as a call to a method named `function`
        // with a trailing closure -- emit the closure directly (the `function` keyword in call
        // position is a JS syntax error). Real @GsNative bodies bypass this (verbatim emit).
        if (method == 'function') {
            def cl = args.find { it instanceof ClosureExpression }
            return cl ? emitClosure(cl) : '(function(){})'
        }

        // grooscript nativeJs("expr") in expression position -> the raw JS, parenthesized
        if (method == 'nativeJs') {
            if (args && args[0] instanceof ConstantExpression && args[0].value instanceof String) {
                return '(' + args[0].value + ')'
            }
            return args ? emitExpr(args[0]) : 'undefined'
        }

        // println / print
        if (isThisImplicit && (method == 'println' || method == 'print')) {
            return 'console.log(' + (args ? args.collect { 'D$.str(' + emitExpr(it) + ')' }.join(', ') : '') + ')'
        }

        // implicit-this call: a known instance method inside a class -> this.m();
        // a static method -> ClassName.m() (ES6 statics are NOT on the prototype, and in
        // static initializers/methods top-level `this` is not the class);
        // otherwise a script-level function or a closure-valued local -> bare m().
        if (isThisImplicit) {
            if (method == 'getClass') return 'D$.cls(this)'
            // locals/params shadow methods (Groovy scoping): a method `callback(callback)`
            // calling `callback()` must invoke the PARAM, not recurse into itself
            if (_curLocals && _curLocals.contains(method)) {
                return method + '(' + argJs() + ')'
            }
            if (_curStaticMethods && _curStaticMethods.contains(method)) {
                return _curClassName + '.' + method + '(' + argJs() + ')'
            }
            if (!_inStatic && _curMethods && _curMethods.contains(method)) {
                return selfRef() + '.' + method + '(' + argJs() + ')'
            }
            // closure-valued fields called like methods (e.g. `static checkVersion = { cb -> }`)
            if (_curStaticFields && _curStaticFields.contains(method)) {
                return _curClassName + '.' + method + '(' + argJs() + ')'
            }
            if (!_inStatic && _curFields && _curFields.contains(method)) {
                return selfRef() + '.' + method + '(' + argJs() + ')'
            }
            // Unknown implicit-this call INSIDE a class: prefer a real script-level function,
            // otherwise dispatch through the object so methodMissing sees it -- Groovy's rule,
            // and what the o-broker proxies and any methodMissing class depend on. A bare call
            // was a hard ReferenceError instead. `typeof` on an undeclared name is safe; at
            // script level there is no `this` to dispatch on, so the bare call stays [v4m54].
            if (_curClassName && !_inStatic) {
                def aa = argJs()
                def dyn = _inClosure > 0 ? '_this$' : 'this'
                return "(typeof ${method} === 'function' ? ${method}(${aa}) : D\$.mc(${dyn}, ${jsStr(method)}, [${aa}]))".toString()
            }
            return method + '(' + argJs() + ')'
        }

        def obj = emitExpr(objE)

        // `x.await()` -> ES2017 `await` when the enclosing function was emitted async [v4m50].
        // Outside one (script top level) the Promise is returned un-awaited rather than
        // emitting a SyntaxError.
        if (method == 'await' && args.isEmpty()) {
            return _inAsync > 0 ? "(await D\$.aw(${obj}))".toString() : "D\$.aw(${obj})".toString()
        }

        // GDK dispatch: receiver type unknown at CONVERSION phase -> route through D$.
        // Safe-nav (a?.size()) short-circuits the WHOLE call to null in Groovy, so safe
        // calls get an IIFE null guard BEFORE the helper (helpers' null-leniency is for
        // non-safe grooscript-parity only).
        if (GDK_ROUTED.contains(method)) {
            Closure gdk = { String body -> e.safe ? "((_r)=>(_r==null?null:${body}))(${obj})".toString().replace('@R@', '_r') : body.replace('@R@', obj) }
            switch (method) {
                case 'getClass': return gdk("D\$.cls(@R@)".toString())
                case 'toString': return gdk("D\$.str(@R@)".toString())
                case 'length':   // Groovy String.length() -> D$.size (JS .length is a property)
                case 'size':     return gdk("D\$.size(@R@)".toString())
                case 'find':     // (s =~ p).find() is Matcher.find(), a boolean -- not collection find
                    if (!args && objE instanceof BinaryExpression && objE.operation.text == '=~') return "(${obj} != null)".toString()
                default:
                    def a = argJs()
                    return gdk("D\$.${method}(@R@${a ? ', ' + a : ''})".toString())
            }
        }

        // generic call: direct for super/this/class receivers; otherwise runtime dispatch via
        // D$.mc (real method -> methodMissing -> getProperty-returned closure) -- the o broker's
        // service proxies (OObject) depend on methodMissing for every remote call.
        if (objE instanceof VariableExpression && objE.name == 'super') {
            // methods are per-instance closures (gs architecture) -- `super` is illegal there;
            // parent versions are captured in _super$ before the child reassigns them
            if (_inClosure > 0) {
                def a = argJs()
                return "((_super\$.${method} || _self.${method}).call(_this\$${a ? ', ' + a : ''}))".toString()
            }
            return 'super.' + method + '(' + argJs() + ')'
        }
        // Groovy Date.parse(pattern, text): JS Date.parse ignores the 2nd arg and returns
        // millis, so the 2-arg static form was silently wrong. Route it to D$.dparse [v4m37].
        if (objE instanceof ClassExpression && simpleTypeName(objE.type.nameWithoutPackage) == 'Date' &&
            method == 'parse' && e.arguments instanceof ArgumentListExpression &&
            ((ArgumentListExpression) e.arguments).expressions.size() == 2) {
            return "D\$.dparse(${argJs()})".toString()
        }
        if (isDirectReceiver(objE)) {
            if (e.safe) return "((_r)=>(_r==null?null:_r.${method}(${argJs()})))(${obj})".toString()
            return obj + '.' + method + '(' + argJs() + ')'
        }
        def argsArr = '[' + argJs() + ']'
        if (e.safe) return "((_r)=>(_r==null?null:D\$.mc(_r, ${jsStr(method)}, ${argsArr})))(${obj})".toString()
        return "D\$.mc(${obj}, ${jsStr(method)}, ${argsArr})".toString()
    }

    private String emitArgs(args) {
        if (args instanceof TupleExpression) return args.expressions.collect { emitExpr(it) }.join(', ')
        return ''
    }

    private void emitScriptMethod(MethodNode m) {
        useModuleOf(m.declaringClass)
        def params = paramList(m.parameters)
        def savedAsync = _inAsync
        _inAsync = hasAwait(m.code) ? 1 : 0
        line("${_inAsync ? 'async ' : ''}function ${m.name}(${params}) {".toString())
        indent {
            def savedLocals = _curLocals
            _curLocals = (m.parameters.collect { it.name } as Set)
            def code = m.code
            def stmts = (code instanceof BlockStatement) ? code.statements : (code ? [code] : [])
            stmts.eachWithIndex { st, i ->
                trackLocals(st)
                if (i == stmts.size() - 1 && st instanceof ExpressionStatement && !(st.expression instanceof DeclarationExpression) && !isVoidReturn(m)) {
                    if (st.lineNumber > 0) mapLine(st.lineNumber, st.columnNumber)
                    line('return ' + emitExpr(st.expression) + ';')
                } else { emitStmt(st) }
            }
            _curLocals = savedLocals
        }
        line('}')
        _inAsync = savedAsync
    }

    /**
     * Parameter list. A TRAILING ARRAY parameter is Groovy varargs -- `def f(a, Object[] b)`
     * called as `f(1,2,3)` gives b == [2,3] -- so it emits as a JS rest param [v4m55].
     * Without this the extra arguments were simply dropped and b was undefined.
     */
    private String paramList(Parameter[] ps) {
        if (ps == null || ps.length == 0) return ''
        def out = []
        ps.eachWithIndex { p, i ->
            if (i == ps.length - 1 && p.type?.isArray()) out << ('...' + p.name)
            else out << (p.initialExpression != null ? "${p.name} = ${emitExpr(p.initialExpression)}".toString() : p.name)
        }
        out.join(', ')
    }

    private boolean isVoidReturn(MethodNode m) { m.returnType?.name == 'void' }

    /** True for a statement-level grooscript nativeJs("...") call with a constant string arg. */
    private boolean isNativeJsCall(Expression e) {
        if (!(e instanceof MethodCallExpression)) return false
        if (e.methodAsString != 'nativeJs') return false
        def args = e.arguments instanceof TupleExpression ? e.arguments.expressions : []
        return args && args[0] instanceof ConstantExpression && args[0].value instanceof String
    }

    private String nativeJsRaw(MethodCallExpression e) {
        e.arguments.expressions[0].value.toString()
    }

    // =====================================================================
    // Emit: user classes
    // =====================================================================

    /**
     * Groovy trait. At CONVERSION it is still a plain ClassNode carrying
     * @groovy.transform.Trait with its method BODIES intact -- the trait transform that would
     * split it into an interface plus a helper class runs later, at SEMANTIC_ANALYSIS. That is
     * what makes mixing traits in at this phase possible at all.
     */
    private boolean isTrait(ClassNode cn) {
        cn.annotations?.any { it.classNode?.nameWithoutPackage == 'Trait' }
    }

    /**
     * Traits this class receives, in INSTALL order (earliest first, so a later trait -- and
     * finally the class's own member -- overwrites an earlier one). Groovy: the last trait
     * declared wins, and the implementing class beats every trait. A trait may itself implement
     * traits, so this is transitive. Superclass traits are deliberately NOT included: the parent
     * constructor installs its own via super.$gsBind(), and the child then overwrites.
     */
    private List traitsOf(ClassNode cn) {
        def out = []
        def seen = [] as Set
        Closure walk
        walk = { ClassNode c ->
            if (c == null) return
            // `trait B extends A` puts A on superClass, NOT on interfaces -- at CONVERSION a
            // trait is still an ordinary ClassNode. Following only interfaces missed the whole
            // parent trait, so its members vanished silently [v4m54]. The isTrait guard keeps a
            // real superclass out: that one installs its own members via super.$gsBind().
            def sup = simpleTypeName(c.superClass?.nameWithoutPackage)
            def sn = sup ? _classNodesByName?.get(sup) : null
            if (sn && isTrait(sn) && seen.add(sup)) { walk(sn); out << sn }
            c.interfaces?.each { i ->
                def nm = simpleTypeName(i.nameWithoutPackage)
                def tn = _classNodesByName?.get(nm)
                if (tn && seen.add(nm)) {
                    walk(tn)                       // a trait's own traits install first
                    if (isTrait(tn)) out << tn
                }
            }
        }
        walk(cn)
        out
    }

    /** Every interface/trait name this class satisfies, transitively and up the super-chain. */
    private Set ifaceNamesOf(ClassNode cn) {
        def out = [] as Set
        Closure walk
        walk = { ClassNode c ->
            if (c == null) return
            c.interfaces?.each { i ->
                def nm = simpleTypeName(i.nameWithoutPackage)
                if (out.add(nm)) walk(_classNodesByName?.get(nm))
            }
            def sup = simpleTypeName(c.superClass?.nameWithoutPackage)
            if (sup && _classNodesByName?.containsKey(sup)) walk(_classNodesByName[sup])
        }
        walk(cn)
        out
    }

    private Set fieldNamesOf(ClassNode cn) {
        def names = [] as Set
        cn.fields.each { if (!it.synthetic && !it.name.startsWith('$') && it.name != 'metaClass') names << it.name }
        cn.properties.each { names << it.name }
        names
    }

    private List topoSortClasses(List classes) {
        def byName = classes.collectEntries { [(simpleClassName(it)): it] }
        def done = []
        def seen = [] as Set
        Closure visit
        visit = { ClassNode cn ->
            def nm = simpleClassName(cn)
            if (seen.contains(nm)) return
            seen << nm
            def sup = cn.superClass
            def supNm = sup ? simpleTypeName(sup.nameWithoutPackage) : null
            if (supNm && byName.containsKey(supNm)) visit(byName[supNm])
            done << cn
        }
        classes.each { visit(it) }
        done
    }

    private void emitUserClasses(List classes) {
        topoSortClasses(classes).each { emitClass(it) }
    }

    private void emitClass(ClassNode cn) {
        useModuleOf(cn)
        def name = simpleClassName(cn)
        def sup = cn.superClass
        def supNm = sup ? simpleTypeName(sup.nameWithoutPackage) : null
        def hasSuper = sup && sup.name != 'java.lang.Object' && _allClassNames.contains(supNm)
        def ext = hasSuper ? (' extends ' + supNm) : ''
        mapLine(cn.lineNumber, cn.columnNumber)
        def kw = 'cla' + 'ss'   // avoid literal `class <ident>` in source (Service preprocessor regex)
        line("${kw} ${name}${ext} {".toString())
        _curClassName = name
        _curFields = collectAllFields(cn)
        _curStaticFields = staticFieldNames(cn) + traitsOf(cn).collectMany { staticFieldNames(it) }
        _curMethods = collectAllMethods(cn)
        _curStaticMethods = collectAllStaticMethods(cn)
        // gs architecture: instance methods become per-instance closures (fields lexical via
        // _self, `this` dynamic -- Vue hooks receive the proxy); statics + @GsNative stay on
        // the class (native bodies use raw `this` and get bindAll'd).
        def realMs = cn.methods.findAll { !it.synthetic && !it.name.startsWith('$') && it.name != '<clinit>' && it.name != '<init>' }
        // Trait members are installed FIRST so the class's own overwrite them [v4m53].
        def traits = traitsOf(cn)
        def ownNames = realMs.collect { it.name } as Set
        def traitMs = traits.collectMany { tn ->
            tn.methods.findAll { !it.synthetic && !it.static && !isGsNative(it) && it.code != null }
        }
        def traitProtoMs = traits.collectMany { tn ->
            tn.methods.findAll { !it.synthetic && (it.static || isGsNative(it)) && !ownNames.contains(it.name) }
        }
        def instanceMs = traitMs + realMs.findAll { !it.static && !isGsNative(it) }
        def protoMs = traitProtoMs + realMs.findAll { it.static || isGsNative(it) }
        indent {
            emitConstructor(cn, hasSuper, instanceMs)
            protoMs.each { emitInstanceMethod(cn, it) }
        }
        line('}')
        _inStatic = true
        // Trait statics belong to each implementing class (Groovy gives every implementor its
        // own copy), and they initialise before the class's own [v4m54].
        (traits.collectMany { staticInits(it) } + staticInits(cn)).each { mi ->
            resetLocals()
            line("${name}.${mi.name} = ${emitExpr(mi.expr)};".toString())
        }
        _inStatic = false
        // Groovy unifies instance<->static property access (inst.staticField reads/writes the
        // static). Expose statics as prototype accessors so plain-JS writers (layout scripts)
        // and V4 code agree on one storage location: the constructor.
        if (_curStaticFields) {
            def sf = _curStaticFields.findAll { it }
            if (sf) line("D\$.statics(${name}, [${sf.collect { jsStr(it) }.join(', ')}]);".toString())
        }
        // Traits and interfaces have no JS class, so `x instanceof Greetable` cannot be a native
        // instanceof -- register the names the class satisfies and let D$.isa answer [v4m53].
        def ifn = ifaceNamesOf(cn)
        if (ifn) line("D\$.iface(${name}, [${ifn.collect { jsStr(it) }.join(', ')}]);".toString())
        // Enum constants are declared AFTER the class so the class's own methods and statics
        // already exist on it [v4m57].
        if (cn.isEnum()) {
            def consts = enumConstants(cn)
            if (consts) line("D\$.enumOf(${name}, [${consts.collect { jsStr(it) }.join(', ')}]);".toString())
        }
        _curClassName = null; _curFields = null; _curStaticFields = null; _curMethods = null; _curStaticMethods = null
    }

    private Set collectAllFields(ClassNode cn) {
        def names = fieldNamesOf(cn)
        traitsOf(cn).each { names.addAll(fieldNamesOf(it)) }   // trait properties are real fields on the implementor
        // NOTE: at Phases.CONVERSION cn.superClass is an UNRESOLVED stub (empty methods/fields).
        // Walk the hierarchy by NAME against the real ClassNodes in this bundle instead.
        def supName = simpleTypeName(cn.superClass?.nameWithoutPackage)
        int guard = 0
        while (supName && _classNodesByName?.containsKey(supName) && guard++ < 30) {
            def sn = _classNodesByName[supName]
            names.addAll(fieldNamesOf(sn))
            supName = simpleTypeName(sn.superClass?.nameWithoutPackage)
        }
        names
    }

    private Set collectAllMethods(ClassNode cn) {
        def names = cn.methods.findAll { !it.synthetic }.collect { it.name } as Set
        traitsOf(cn).each { tn -> names.addAll(tn.methods.findAll { !it.synthetic }.collect { it.name }) }
        // Walk super-chain by NAME (see collectAllFields note about CONVERSION-phase stubs).
        def supName = simpleTypeName(cn.superClass?.nameWithoutPackage)
        int guard = 0
        while (supName && _classNodesByName?.containsKey(supName) && guard++ < 30) {
            def sn = _classNodesByName[supName]
            names.addAll(sn.methods.findAll { !it.synthetic }.collect { it.name })
            supName = simpleTypeName(sn.superClass?.nameWithoutPackage)
        }
        names
    }

    /** Static method names across the (by-name) hierarchy -- ES6 `extends` inherits statics. */
    private Set collectAllStaticMethods(ClassNode cn) {
        def names = cn.methods.findAll { !it.synthetic && it.static }.collect { it.name } as Set
        traitsOf(cn).each { tn -> names.addAll(tn.methods.findAll { !it.synthetic && it.static }.collect { it.name }) }
        def supName = simpleTypeName(cn.superClass?.nameWithoutPackage)
        int guard = 0
        while (supName && _classNodesByName?.containsKey(supName) && guard++ < 30) {
            def sn = _classNodesByName[supName]
            names.addAll(sn.methods.findAll { !it.synthetic && it.static }.collect { it.name })
            supName = simpleTypeName(sn.superClass?.nameWithoutPackage)
        }
        names
    }

    /**
     * Enum constant names in declaration order. 0x4000 is ACC_ENUM -- it separates the real
     * constants from the synthetic MIN_VALUE/MAX_VALUE the parser also adds as static fields.
     */
    private List enumConstants(ClassNode cn) {
        cn.fields.findAll { it.static && (it.modifiers & 0x4000) != 0 }.collect { it.name }
    }

    private Set staticFieldNames(ClassNode cn) {
        def s = [] as Set
        cn.fields.each { if (it.static && !it.synthetic) s << it.name }
        cn.properties.each { if (it.static) s << it.name }
        s
    }

    /** Instance field/property initializers as [name, expr] (properties win). */
    private List instanceInits(ClassNode cn) {
        def result = []
        cn.properties.each { p -> if (!p.static && p.initialExpression != null) result << [name: p.name, expr: p.initialExpression] }
        cn.fields.each { f ->
            if (!f.static && !f.synthetic && f.name != 'metaClass' && f.initialValueExpression != null && !result.any { it.name == f.name })
                result << [name: f.name, expr: f.initialValueExpression]
        }
        result
    }

    /** Static field/property initializers as [name, expr]. */
    private List staticInits(ClassNode cn) {
        def result = []
        cn.properties.each { p -> if (p.static && p.initialExpression != null) result << [name: p.name, expr: p.initialExpression] }
        cn.fields.each { f ->
            if (f.static && !f.synthetic && f.name != 'metaClass' && f.initialValueExpression != null && !result.any { it.name == f.name })
                result << [name: f.name, expr: f.initialValueExpression]
        }
        result
    }

    /**
     * Groovy construction order on an ES6 class [v4m50; binding vars v4m51]:
     *   constructor(...a) -- does its work ONCE, in the most-derived class only (new.target);
     *                        ancestors just chain super(). Every per-instance method closure
     *                        (child overrides included) is bound BEFORE any constructor body
     *                        runs, so a parent constructor calling an overridden method reaches
     *                        the child's version, as in Groovy.
     *   $gsBind()         -- super.$gsBind(), then this class's closures (_super$ captured between).
     *   $gsInit(params)   -- super.$gsInit(<the explicit super(..) args, else none>) first, then
     *                        this class's field initialisers, then the constructor body.
     * Both helpers are prototype methods; D$.bindAll/metaClass skip the `$gs` prefix.
     */
    private void emitConstructor(ClassNode cn, boolean hasSuper, List instanceMs) {
        def name = simpleClassName(cn)
        def ctors = cn.declaredConstructors.findAll { !it.synthetic }
        // Trait property initialisers run before the class's own, same precedence as methods.
        def inits = traitsOf(cn).collectMany { instanceInits(it) } + instanceInits(cn)
        line('constructor(...a) {')
        indent {
            if (hasSuper) line('super();')
            line("if (new.target === ${name}) { D\$.bindAll(this); this.\$gsBind(); this.\$gsInit(...a); }".toString())
        }
        line('}')
        line('$gsBind() {')
        indent {
            if (hasSuper) line('super.$gsBind();')
            line('const _self = this;')
            emitSuperCapture(cn, instanceMs)
            instanceMs.each { emitMethodClosure(it) }
        }
        line('}')
        Closure emitInits = { inits.each { mi -> resetLocals(); line("this.${mi.name} = ${emitExpr(mi.expr)};".toString()) } }
        if (ctors.size() <= 1) {
            def c = ctors ? ctors[0] : null
            def params = c ? paramList(c.parameters) : ''
            line("\$gsInit(${params}) {".toString())
            indent {
                line('const _self = this;')
                emitCtorBody(c, hasSuper, emitInits)
            }
            line('}')
        } else {
            line('$gsInit(...a) {')
            indent {
                line('const _self = this;')
                ctors.each { c ->
                    line("if (a.length === ${c.parameters.length}) {".toString())
                    indent {
                        c.parameters.eachWithIndex { p, i -> line("let ${p.name} = a[${i}];".toString()) }
                        emitCtorBody(c, hasSuper, emitInits)
                    }
                    line('}')
                }
            }
            line('}')
        }
    }

    /**
     * super(..)/this(..) chaining, field initialisers, then the body. Groovy runs the parent
     * constructor first (implicitly super() when the body has no explicit call); this(..)
     * delegates wholesale, so the field initialisers are NOT run a second time.
     */
    private void emitCtorBody(ConstructorNode c, boolean hasSuper, Closure emitInits) {
        def savedLocals = _curLocals
        def paramNames = ((c?.parameters ?: []).collect { it.name } as Set)
        _curLocals = paramNames
        def code = c?.code
        def stmts = (code instanceof BlockStatement) ? code.statements : (code ? [code] : [])
        def first = stmts ? stmts[0] : null
        def chain = (first instanceof ExpressionStatement && first.expression instanceof ConstructorCallExpression &&
                     (first.expression.superCall || first.expression.thisCall)) ? first.expression : null
        if (chain?.thisCall) {
            line("this.\$gsInit(${emitArgs(chain.arguments)});".toString())
        } else {
            if (hasSuper) line("super.\$gsInit(${chain ? emitArgs(chain.arguments) : ''});".toString())
            emitInits()
        }
        _curLocals = (paramNames as Set)
        stmts.eachWithIndex { st, i ->
            if (i == 0 && chain != null) return
            trackLocals(st)
            emitStmt(st)
        }
        _curLocals = savedLocals
    }

    private void emitInstanceMethod(ClassNode cn, MethodNode m) {
        def savedAsync = _inAsync
        _inAsync = (!isGsNative(m) && hasAwait(m.code)) ? 1 : 0
        def prefix = (m.static ? 'static ' : '') + (_inAsync ? 'async ' : '')
        def params = paramList(m.parameters)
        mapLine(m.lineNumber, m.columnNumber)
        line("${prefix}${methodName(m.name)}(${params}) {".toString())
        if (isGsNative(m)) {
            emitGsNativeBody(m)
        } else {
            def savedStatic = _inStatic
            _inStatic = m.static
            indent {
                line('const _self = this;')
                emitBodyStmts(m, m.parameters, !isVoidReturn(m))
            }
            _inStatic = savedStatic
        }
        line('}')
        _inAsync = savedAsync
    }

    /**
     * Parent method versions captured BEFORE the child constructor reassigns them --
     * super.m() inside method-closures resolves through this (function closures have no
     * `super` binding). Runs after super() so this.m is the parent's own-prop closure.
     */
    private void emitSuperCapture(ClassNode cn, List instanceMs) {
        def parentNames = [] as Set
        def supName = simpleTypeName(cn.superClass?.nameWithoutPackage)
        int guard = 0
        while (supName && _classNodesByName?.containsKey(supName) && guard++ < 30) {
            def sn = _classNodesByName[supName]
            parentNames.addAll(sn.methods.findAll { !it.synthetic }.collect { it.name })
            supName = simpleTypeName(sn.superClass?.nameWithoutPackage)
        }
        def captured = instanceMs*.name.findAll { parentNames.contains(it) && (it ==~ /[A-Za-z_\$][A-Za-z0-9_\$]*/) }
        if (captured) {
            line("const _super\$ = { ${captured.unique().collect { "${it}: this.${it}" }.join(', ')} };".toString())
        } else {
            line('const _super$ = {};')
        }
    }

    /** Instance method as a per-instance closure: fields via _self, `this` dynamic (gs parity). */
    private void emitMethodClosure(MethodNode m) {
        def params = paramList(m.parameters)
        mapLine(m.lineNumber, m.columnNumber)
        def lhs = (m.name ==~ /[A-Za-z_\$][A-Za-z0-9_\$]*/) ? "_self.${m.name}" : "_self[${jsStr(m.name)}]"
        def savedAsync = _inAsync
        _inAsync = hasAwait(m.code) ? 1 : 0
        line("${lhs} = ${_inAsync ? 'async ' : ''}function(${params}) {".toString())
        _inClosure++
        indent {
            line('const _this$ = (this === undefined || this === globalThis) ? _self : this;')
            emitBodyStmts(m, m.parameters, !isVoidReturn(m))
        }
        _inClosure--
        _inAsync = savedAsync
        line('};')
    }

    /** True if the method carries the @GsNative annotation (body is raw JS in a block comment). */
    private boolean isGsNative(MethodNode m) {
        m.annotations?.any { it.classNode?.nameWithoutPackage == 'GsNative' }
    }

    /**
     * @GsNative method bodies are raw JavaScript inside a block comment between the method
     * braces. Groovy strips the comment (AST body empty) -- recover the raw JS from the
     * original source and emit it verbatim (this is how grooscript handles @GsNative).
     */
    private void emitGsNativeBody(MethodNode m) {
        def raw = extractMethodSource(m)
        if (!raw) return
        int s = raw.indexOf('/*')
        int e2 = raw.lastIndexOf('*' + '/')
        if (s < 0 || e2 <= s) return
        def body = raw.substring(s + 2, e2)
        body.split('\n', -1).each { ln -> rawLine(ln) }
    }

    /** Original source text spanning a node's line range (1-based inclusive). */
    private String extractMethodSource(MethodNode m) {
        if (_srcLines == null) return null
        // The method's own module, not the class being emitted: a trait's @GsNative member
        // is emitted inside each implementor, but its line numbers belong to the trait's file.
        def mod = m.declaringClass?.module
        int off = mod != null ? offsetOfModule(mod) : _lineOffset
        int a = (m.lineNumber ?: 0) + off - 1
        int b = (m.lastLineNumber ?: 0) + off - 1
        if (a < 0 || b < a || b >= _srcLines.size()) return null
        def sb = new StringBuilder()
        for (int i = a; i <= b; i++) { sb.append(_srcLines[i]); sb.append('\n') }
        sb.toString()
    }

    private void emitBodyStmts(MethodNode m, Parameter[] params, boolean implicitReturn) {
        def savedLocals = _curLocals
        _curLocals = (params.collect { it.name } as Set)
        def code = m.code
        def stmts = (code instanceof BlockStatement) ? code.statements : (code ? [code] : [])
        stmts.eachWithIndex { st, i ->
            trackLocals(st)
            if (i == stmts.size() - 1 && implicitReturn && st instanceof ExpressionStatement && !(st.expression instanceof DeclarationExpression)) {
                if (st.lineNumber > 0) mapLine(st.lineNumber, st.columnNumber)
                def js = emitExpr(st.expression)
                if (js.startsWith('{')) js = '(' + js + ')'
                line('return ' + js + ';')
            } else { emitStmt(st) }
        }
        _curLocals = savedLocals
    }

    private void trackLocals(Statement st) {
        if (st instanceof ExpressionStatement && st.expression instanceof DeclarationExpression) {
            def le = st.expression.leftExpression
            if (le instanceof VariableExpression) _curLocals << le.name
            else if (le instanceof ArgumentListExpression || le instanceof TupleExpression) {
                le.expressions.each { if (it instanceof VariableExpression) _curLocals << it.name }
            }
        }
    }

    private void resetLocals() { _curLocals = ([] as Set) }

    private String methodName(String n) {
        (n ==~ /[A-Za-z_\$][A-Za-z0-9_\$]*/) ? n : ('"' + n + '"')
    }

    // =====================================================================
    // boolean context helper (Groovy truthiness)
    // =====================================================================

    /**
     * A subscript, null-safe or not. Groovy 5 spells a null-safe subscript {@code ?[}; Groovy 3
     * spelled it {@code [} with {@code safe} set. {@code safe} is what the emitter reads.
     */
    private static boolean isIndex(BinaryExpression e) {
        e.operation.text == '[' || e.operation.text == '?['
    }

    private String boolExpr(Expression e) {
        def sn = e.class.simpleName
        if (e instanceof BinaryExpression) {
            def op = e.operation.text
            if (op in ['==','!=','===','!==','<','>','<=','>=','&&','||','in','!in','instanceof','!instanceof','==~']) return emitBinary(e)
        }
        if (sn in ['NotExpression','BooleanExpression']) return emitExpr(e)
        return 'D$.truthy(' + emitExpr(e) + ')'
    }

    // =====================================================================
    // Source map (v3)
    // =====================================================================

    private String buildSourceMap(String src) {
        try {
            return SourceMapV3.generate(_mappings, 'dymicoScriptV4.groovy', src, 'dymicoScriptV4.js')
        } catch (Throwable t) {
            return null
        }
    }

    private void mapLine(int srcLine, int srcCol) {
        // sourceMapService.generate expects [genLine, genCol, srcLine, srcCol] (single source, srcIndex=0).
        if (srcLine > 0) _mappings << [_jsLine, _jsCol, srcLine + _lineOffset - 1, Math.max(0, (srcCol ?: 1) - 1)]
    }

    // =====================================================================
    // Low-level emit helpers
    // =====================================================================

    private void w(String s) { _sb.append(s); _jsCol += s.length() }
    private void wn() { _sb.append('\n'); _jsLine++; _jsCol = 0 }
    private void line(String s) { w(indentStr() + s); wn() }
    private void rawLine(String s) { _sb.append(s); _sb.append('\n'); _jsLine++; _jsCol = 0 }  // verbatim, no indent (for @GsNative JS)
    private String indentStr() { '  ' * _indentN }
    private void indent(Closure c) { _indentN++; c.call(); _indentN-- }

    // buffer swap for nested emission (closures)
    private Object swapBuffer() {
        def saved = [_sb, _jsLine, _jsCol]
        _sb = new StringBuilder()
        return saved
    }
    private String restoreBuffer(Object saved) {
        def inner = _sb.toString()
        _sb = saved[0]; _jsLine = saved[1]; _jsCol = saved[2]
        return inner
    }

    // =====================================================================
    // String helpers
    // =====================================================================

    private static String jsStr(String s) {
        '"' + s.replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n').replace('\r', '\\r').replace('\t', '\\t') + '"'
    }

    private static String gstrChunk(String s) {
        s.replace('\\', '\\\\').replace('`', '\\`').replace('$', '\\$')
    }
}
