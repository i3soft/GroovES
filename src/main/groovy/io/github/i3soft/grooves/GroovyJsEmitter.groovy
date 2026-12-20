package io.github.i3soft.grooves

import org.codehaus.groovy.control.CompilerConfiguration
import org.codehaus.groovy.control.CompilationUnit
import org.codehaus.groovy.control.Phases
import org.codehaus.groovy.ast.*
import org.codehaus.groovy.ast.expr.*
import org.codehaus.groovy.ast.stmt.*
import groovy.transform.CompileStatic
import groovy.transform.CompileDynamic

/**
 * GroovyJsEmitter -- the GroovES Groovy-to-JavaScript emitter.
 *
 * ONE INSTANCE PER TRANSPILE. The emitter is a stateful walk over the AST ({@code _sb},
 * the per-class member sets ...), so a shared instance would have to serialise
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
@CompileStatic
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
        'capitalize','uncapitalize','indexOf','lastIndexOf',
    ] as Set

    // ---- emit state (reset per transpile) ----
    private StringBuilder _sb
    private int _indentN
    private List<int[]> _mappings
    private List<int[]> _marks      // [source line, source column] of each mark written into the text, by its number
    private List<String> _srcLines         // original source lines (for @GsNative verbatim extraction)
    private Set<String> _allClassNames
    private Map<String, ClassNode> _classNodesByName  // nameWithoutPackage -> real ClassNode (for hierarchy walks)
    private Set<String> _traitNames        // @Trait classes: mixed into implementors, never emitted
    private Set<String> _ifaceNames        // interfaces: no bodies, never emitted
    private Set<String> _curFields
    private Set<String> _curMethods
    private Set<String> _curStaticMethods
    private Set<String> _curStaticFields
    private Set<String> _curLocals
    private String _curClassName
    private int _inClosure = 0   // >0 while emitting a user closure body (field refs -> _self)
    private boolean _inStatic = false  // static method/init: instance members NOT in scope
    private boolean _varTarget = false // emitting an assignment TARGET: never wrap in D$.fs (read-only lookup)
    private int _inAsync = 0           // >0 inside a function emitted `async` (its .await() calls emit `await`)
    private int _swN = 0               // numbers the held subject of each isCase switch
    private int _ovN = 0               // numbers the functions an overload dispatcher chooses between
    private int _anonN = 0             // numbers anonymous classes
    private Map<String, ClassNode> _hiddenClasses         // Outer$1-style classes: anonymous classes and enum constant bodies
    private int _clDepth = 0           // nesting depth of closure EXPRESSIONS (method closures do not count)
    private List<Boolean> _clUsed = [] // per open closure: did its body refer to it by name (_cN)?
    private Set<String> _scriptNames           // script-level functions and binding variables
    private Set<String> _bindingNames = new HashSet<String>()   // the binding variables among them
    private Set<String> _objLocals = new HashSet<String>()   // locals declared holding an object or a string: ++ and -- call next() / previous()
    private Map<String, Set> _intLocals = new HashMap<String, Set>()   // locals declared int/long/short/byte -> the scope (_curLocals) that declared them
    private List<String> _staticStars = []  // the types named by `import static T.*`
    private Map<String, String> _staticImports   // name -> the JavaScript it stands for
    private ClassNode _curRecord       // the record being emitted, when it is one
    private Map<String, Set<String>> _traitSuperRefs = [:]   // trait -> its methods some class calls as Trait.super.m()
    private List<String> _pendingVars = []   // pattern variables waiting to be declared ahead of the statement being built
    // Bundle line of the current module's line 1, minus 1. Zero when the bundle was parsed
    // as one unit; non-zero once each source FILE is parsed separately, because the source
    // map and @GsNative verbatim extraction both index the concatenated bundle.
    private int _lineOffset = 0
    private Map<ModuleNode, Integer> _offsetByModule = null   // ModuleNode -> that offset

    /** Transpile modern JS. Returns [success, js, map, errors, warnings, source]. */
    @CompileDynamic
    Map transpile(String src, Set roles = null, List parts = null) {
        try {
            long __tParse = System.currentTimeMillis()
            def modules = parseModules(src, parts)
            long __tEmit = System.currentTimeMillis()
            _sb = new StringBuilder()
            _srcLines = src.readLines()
            _indentN = 0; _mappings = new ArrayList<int[]>(); _marks = new ArrayList<int[]>()
            _lineOffset = 0
            _swN = 0; _ovN = 0; _anonN = 0; _clDepth = 0; _clUsed = []; _pendingVars = []
            _curLocals = null; _curClassName = null; _curRecord = null

            // Anonymous classes and enum constant bodies (Outer$1). They are emitted where they
            // are used, never as classes of their own.
            _hiddenClasses = [:]
            modules.each { mod -> mod.classes.each { if (it.nameWithoutPackage ==~ /.*\$\d+$/) _hiddenClasses[it.nameWithoutPackage] = it } }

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
            // `import static java.lang.Math.max` makes a bare max(...) mean Math.max(...).
            // Not for org.grooscript: grooscript sources import toJsObj, toJavascript and toGroovy
            // from its GrooScript class, which no page defines -- the runtime supplies those names
            // as functions, so they stay bare calls.
            _staticImports = [:]
            modules.each { mod ->
                mod.staticImports.each { String alias, ImportNode imp ->
                    if (imp.type.name.startsWith('org.grooscript.')) return
                    _staticImports[alias] = typeRef(simpleTypeName(imp.type.nameWithoutPackage)) + '.' + imp.fieldName
                }
            }
            // Script-level functions and binding variables: names every closure and class may use directly.
            def scriptMethods = modules.collectMany { mod ->
                mod.classes.findAll { it.isScript() }.collectMany { sc -> sc.methods.findAll { !(it.name in ['main', 'run', '$main']) } }
            }
            def bound = bindingNames(modules)
            _scriptNames = new HashSet(scriptMethods*.name)
            _scriptNames.addAll(bound)
            _bindingNames = new HashSet(bound)
            _staticStars = modules.collectMany { mod -> mod.staticStarImports.values().collect { typeRef(simpleTypeName(it.type.nameWithoutPackage)) } }
            _classNodesByName = [:]; _traitNames = [] as Set; _ifaceNames = [] as Set
            if (userClasses) {
                _classNodesByName = userClasses.collectEntries { [(simpleClassName(it)): it] }
                _traitNames = userClasses.findAll { isTrait(it) }.collect { simpleClassName(it) } as Set
                _ifaceNames = userClasses.findAll { it.isInterface() }.collect { simpleClassName(it) } as Set
                emitUserClasses(userClasses.findAll { !isTrait(it) && (!it.isInterface() || hasStatics(it)) })
            }

            // Script-level methods (def foo(){}) -> hoisted function declarations
            emitScriptMethods(scriptMethods)

            // Script-binding variables: a bare `x = ...` at script level (no def) lives in
            // Groovy's Binding. Declare each once, so strict-mode engines accept the write and
            // class bodies reading it through D$.fs find a real global [v4m50].
            if (bound) line('var ' + bound.join(', ') + ';')

            // Script body statements
            _curLocals = new HashSet()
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

            def js = resolveMarks()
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
    @CompileDynamic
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
    @CompileDynamic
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
        cu.addSource('script.groovy', src)
        cu.compile(Phases.CONVERSION)
        cu.getAST().modules[0]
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
    @CompileDynamic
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
    private List<Statement> scriptStatements(ModuleNode mod) {
        List<Statement> sts = mod.statementBlock?.statements ?: new ArrayList<Statement>()
        if (sts && sts[-1] instanceof ReturnStatement && sts[-1].lineNumber < 0) {
            def e = ((ReturnStatement) sts[-1]).expression
            if (e instanceof ConstantExpression && ((ConstantExpression) e).value == null) return sts.subList(0, sts.size() - 1)
        }
        sts
    }

    /** Bundle line offset of a module (0 when the bundle was parsed as one unit). */
    private int offsetOfModule(ModuleNode mod) {
        if (_offsetByModule == null || mod == null) return 0
        Integer o = _offsetByModule.get(mod)
        o == null ? 0 : o.intValue()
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
        _sb.append(RUNTIME_D).append('\n')
    }

    /*
     * Dispatch rule inside collection helpers: Array -> our impl; string -> our impl;
     * plain object (constructor===Object) -> Map semantics; anything else with an own
     * callable of that name (moment, Set, user classes) -> its own method.
     * Predicates are wrapped in Groovy truth. Closure arity picks (k,v) vs (entry) on maps
     * and extractor vs comparator on sort/min/max/unique.
     */
    private static final String RUNTIME_D = loadRuntime()

    /** The D$ runtime is plain JavaScript in runtime.js, read once per JVM. */
    private static String loadRuntime() {
        def stream = GroovyJsEmitter.getResourceAsStream('runtime.js')
        if (stream == null) throw new IllegalStateException('runtime.js is missing from the GroovES jar')
        try { return new String(stream.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8).stripTrailing() }
        finally { stream.close() }
    }

    // =====================================================================
    // Emit: statements
    // =====================================================================

    /**
     * Emit one statement. {@code tail} marks the last statement of a method or closure body,
     * whose value Groovy returns: the flag travels into the branches of an if/else, a
     * try/catch and a switch, so each one ends in its own {@code return}.
     */
    private void emitStmt(Statement st, boolean tail = false) {
        if (st == null) return
        if (st.lineNumber > 0) mapLine(st.lineNumber, st.columnNumber)
        if (st instanceof BlockStatement) {
            def sts = st.statements
            def labels = st.statementLabels
            if (labels) { line(labels.join(': ') + ': {'); _indentN++ }
            int n = sts.size()
            for (int i = 0; i < n; i++) emitStmt((Statement) sts[i], tail && i == n - 1)
            if (labels) { _indentN--; line('}') }
        } else if (st instanceof ExpressionStatement) {
            def e = st.expression
            if (e instanceof DeclarationExpression) { line(emitDeclaration(e) + ';') }
            else if (isNativeJsCall(e)) {
                // grooscript nativeJs("...raw js..."): emit the string argument VERBATIM as code
                for (String ln : nativeJsRaw((MethodCallExpression) e).split('\n', -1)) rawLine(ln)
            }
            else {
                def js = emitExpr(e)
                if (js.startsWith('{')) js = '(' + js + ')'  // bare object-literal stmt parses as a block
                line((tail ? 'return ' : '') + js + ';')
            }
        } else if (st instanceof ReturnStatement) {
            line('return ' + emitExpr(st.expression) + ';')
        } else if (st instanceof IfStatement) {
            emitIf(st, tail)
        } else if (st instanceof WhileStatement) {
            line(labelPrefix(st) + 'while (' + boolExpr(st.booleanExpression.expression) + ') {')
            _indentN++; emitStmt(st.loopBlock); _indentN--; line('}')
        } else if (st instanceof DoWhileStatement) {
            line(labelPrefix(st) + 'do {'); _indentN++; emitStmt(st.loopBlock); _indentN--
            line('} while (' + boolExpr(st.booleanExpression.expression) + ');')
        } else if (st instanceof ForStatement) {
            emitFor(st)
        } else if (st instanceof TryCatchStatement) {
            emitTryCatch(st, tail)
        } else if (st instanceof ThrowStatement) {
            line('throw ' + emitExpr(st.expression) + ';')
        } else if (st instanceof BreakStatement) {
            line(st.label ? 'break ' + st.label + ';' : 'break;')
        } else if (st instanceof ContinueStatement) {
            line(st.label ? 'continue ' + st.label + ';' : 'continue;')
        } else if (st instanceof SwitchStatement) {
            emitSwitch(st, tail)
        } else if (st instanceof AssertStatement) {
            // Name the SOURCE line. Groovy prints the whole power-assert tree; a bare
            // "Assertion failed" out of a 40-assert file names nothing, and the JS line
            // number does not survive the test runner's wrapper [v4m52].
            def msg = st.messageExpression
            boolean hasMsg = msg != null && !(msg instanceof ConstantExpression && ((ConstantExpression) msg).value == null)
            line('if (!D$.truthy(' + emitExpr(st.booleanExpression.expression) + ')) throw D$.fail(' +
                 (st.lineNumber ?: 0) + (hasMsg ? ', ' + emitExpr(msg) : '') + ');')
        } else if (st instanceof SynchronizedStatement) {
            // One thread: the lock is nothing, the body is everything.
            emitStmt(st.code, tail)
        } else if (st instanceof EmptyStatement) {
            // nothing
        } else {
            line('/* TODO-stmt: ' + st.class.simpleName + ' */')
        }
    }

    /** {@code outer: } for a labelled loop, so {@code break outer} / {@code continue outer} have a target. */
    private static String labelPrefix(Statement st) {
        def labels = st.statementLabels
        labels ? labels.join(': ') + ': ' : ''
    }

    private void emitIf(IfStatement st, boolean tail = false) {
        line('if (' + boolExpr(st.booleanExpression.expression) + ') {')
        _indentN++; emitStmt(st.ifBlock, tail); _indentN--
        def eb = st.elseBlock
        while (eb instanceof IfStatement) {
            def ei = (IfStatement) eb
            line('} else if (' + boolExpr(ei.booleanExpression.expression) + ') {')
            _indentN++; emitStmt(ei.ifBlock, tail); _indentN--
            eb = ei.elseBlock
        }
        if (eb != null && !(eb instanceof EmptyStatement)) {
            line('} else {'); _indentN++; emitStmt(eb, tail); _indentN--
        }
        line('}')
    }

    private void emitFor(ForStatement st) {
        def coll = st.collectionExpression
        def label = labelPrefix(st)
        def savedLocals = _curLocals
        if (coll instanceof ClosureListExpression) {
            // C-style for(init; cond; update). Each of the three may be empty, and init and
            // update may each hold several comma-separated expressions.
            def parts = coll.expressions
            def init = forClause(parts[0], true)
            def cond = parts[1] instanceof EmptyExpression ? '' : boolExpr(parts[1])
            def upd = forClause(parts[2], false)
            line(label + "for (${init}; ${cond}; ${upd}) {".toString())
        } else {
            // for (x in coll): D$.iter normalises Array/String/Map(entries)/iterable receivers
            def v = st.variable.name
            def idx = st.indexVariable?.name
            _curLocals = new HashSet(_curLocals ?: [])
            _curLocals << v
            if (idx) _curLocals << idx
            // for-in var must be `let`: Groovy allows reassigning the loop variable
            // in the body (e.g. `for (d in id) { d = +d }` in RootComponent.ruleValidRsaId);
            // a `const` loop var throws "Assignment to constant variable" at runtime.
            if (idx) line(label + "for (let [${idx}, ${v}] of D\$.iter(${emitExpr(coll)}).entries()) {".toString())
            else line(label + "for (let ${v} of D\$.iter(${emitExpr(coll)})) {".toString())
        }
        _indentN++; emitStmt(st.loopBlock); _indentN--
        line('}')
        _curLocals = savedLocals
    }

    /** One clause of a C-style for: nothing, one expression, or several joined by commas. */
    private String forClause(Expression e, boolean isInit) {
        if (e == null || e instanceof EmptyExpression) return ''
        def list = (e instanceof ClosureListExpression) ? ((ClosureListExpression) e).expressions : [e]
        def out = []
        list.eachWithIndex { Expression x, int i ->
            if (x instanceof DeclarationExpression) {
                def d = emitDeclaration(x)
                out << (i > 0 && d.startsWith('let ') ? d.substring(4) : d)   // let i = 0, j = 10
            } else out << emitExpr(x)
        }
        out.join(', ')
    }

    /** A catch whose type takes everything: {@code catch (e)}, Exception, Throwable. */
    private static boolean isCatchAll(CatchStatement cs) {
        def n = cs.variable?.type?.nameWithoutPackage
        n == null || n == 'Exception' || n == 'Throwable' || n == 'Object'
    }

    /**
     * JavaScript has one catch clause and no types on it. A single catch-all stays that one
     * clause; anything typed becomes a chain of type tests inside it, and an exception none of
     * them claims is thrown again -- which is what lets an outer handler see it.
     */
    private void emitTryCatch(TryCatchStatement st, boolean tail = false) {
        line('try {')
        _indentN++; emitStmt(st.tryStatement, tail); _indentN--
        def cs = st.catchStatements
        if (cs.size() == 1 && isCatchAll(cs[0])) {
            line('} catch (' + cs[0].variable.name + ') {')
            def saved = _curLocals
            _curLocals = new HashSet(_curLocals ?: []); _curLocals << cs[0].variable.name
            _indentN++; emitStmt(cs[0].code, tail); _indentN--
            _curLocals = saved
        } else if (cs) {
            line('} catch (_e$) {')
            _indentN++
            boolean open = true
            cs.eachWithIndex { CatchStatement c, int i ->
                if (!open) return
                def all = isCatchAll(c)
                def head = all ? '{' : 'if (' + instanceOfJs('_e$', simpleTypeName(c.variable.type.nameWithoutPackage)) + ') {'
                line((i > 0 ? '} else ' : '') + head)
                def saved = _curLocals
                _curLocals = new HashSet(_curLocals ?: []); _curLocals << c.variable.name
                _indentN++
                line('let ' + c.variable.name + ' = _e$;')
                emitStmt(c.code, tail)
                _indentN--
                _curLocals = saved
                if (all) open = false
            }
            line(open ? '} else { throw _e$; }' : '}')
            _indentN--
        }
        def fin = st.finallyStatement
        if (fin != null && !(fin instanceof EmptyStatement)) {
            line('} finally {'); _indentN++; emitStmt(fin); _indentN--
        }
        line('}')
    }

    /** A case label JavaScript's own strict comparison answers the way Groovy's isCase does. */
    private static boolean isPlainCase(Expression e) {
        e instanceof ConstantExpression && (((ConstantExpression) e).value instanceof String || ((ConstantExpression) e).value instanceof Number)
    }

    /**
     * Groovy matches a case with {@code isCase}: a class, a range, a list, a pattern and a
     * closure are all valid labels. When every label is a plain string or number the native
     * switch is already right. Otherwise the subject is held once and each label becomes a
     * test under {@code switch (true)}, which keeps fall-through, break and default as written.
     */
    private void emitSwitch(SwitchStatement st, boolean tail = false) {
        def cases = st.caseStatements
        boolean plain = cases.every { isPlainCase(it.expression) }
        String subject = null
        if (plain) {
            line(labelPrefix(st) + 'switch (' + emitExpr(st.expression) + ') {')
        } else {
            subject = '_sw' + (_swN++)
            line('{')
            _indentN++
            line('const ' + subject + ' = ' + emitExpr(st.expression) + ';')
            line(labelPrefix(st) + 'switch (true) {')
        }
        _indentN++
        def dflt = st.defaultStatement
        boolean hasDefault = dflt != null && !(dflt instanceof EmptyStatement)
        cases.eachWithIndex { CaseStatement cs, int i ->
            line('case ' + (plain ? emitExpr(cs.expression) : caseTest(cs.expression, subject)) + ':')
            _indentN++; emitCaseBody(cs.code, tail, !hasDefault && i == cases.size() - 1); _indentN--
        }
        if (hasDefault) {
            line('default:')
            _indentN++; emitCaseBody(dflt, tail, true); _indentN--
        }
        _indentN--
        line('}')
        if (!plain) { _indentN--; line('}') }
    }

    /**
     * A case body in tail position returns its last value: the statement before a closing
     * {@code break}, or the last statement of the final case.
     */
    private void emitCaseBody(Statement code, boolean tail, boolean lastCase) {
        if (!tail || !(code instanceof BlockStatement)) { emitStmt(code, tail && lastCase); return }
        def sts = ((BlockStatement) code).statements
        int n = sts.size()
        boolean endsInBreak = n > 0 && sts[n - 1] instanceof BreakStatement && !((BreakStatement) sts[n - 1]).label
        if (endsInBreak && n > 1 && sts[n - 2] instanceof ExpressionStatement &&
            !(((ExpressionStatement) sts[n - 2]).expression instanceof DeclarationExpression)) {
            for (int i = 0; i < n - 1; i++) emitStmt((Statement) sts[i], i == n - 2)
        } else {
            for (int i = 0; i < n; i++) emitStmt((Statement) sts[i], lastCase && !endsInBreak && i == n - 1)
        }
    }

    /** The test one non-plain case label makes against the held subject. */
    private String caseTest(Expression e, String subject) {
        if (e instanceof ClassExpression) return instanceOfJs(subject, simpleTypeName(e.type.nameWithoutPackage))
        if (e instanceof VariableExpression && isTypeName(((VariableExpression) e).name)) return instanceOfJs(subject, ((VariableExpression) e).name)
        if (e instanceof ConstantExpression && ((ConstantExpression) e).value == null) return '(' + subject + ' == null)'
        'D$.isCase(' + emitExpr(e) + ', ' + subject + ')'
    }

    private static final Set BUILTIN_TYPES = ['String','GString','CharSequence','Integer','Long','Short','Byte','Float','Double',
        'Number','BigDecimal','BigInteger','Boolean','Character','List','ArrayList','LinkedList','Collection','Iterable',
        'Set','HashSet','LinkedHashSet','TreeSet','Map','HashMap','LinkedHashMap','TreeMap','Closure','Function','Date',
        'Object','Range','Pattern','Enum'] as Set

    /** True when a bare name is known to be a type: a class of this bundle, a built-in, an exception. */
    private boolean isTypeName(String n) {
        if (n == null || (_curLocals != null && _curLocals.contains(n))) return false
        (_allClassNames != null && _allClassNames.contains(n)) || BUILTIN_TYPES.contains(n) || isExceptionName(n)
    }

    /** Java exception and error class names the runtime can build: anything ...Exception, plus the JVM's errors. */
    private static boolean isExceptionName(String n) {
        if (n == null) return false
        (n.endsWith('Exception') && n != 'DOMException') || n == 'Throwable' || JAVA_ERRORS.contains(n)
    }

    private static final Set JAVA_ERRORS = ['AssertionError','StackOverflowError','OutOfMemoryError','NoSuchMethodError',
        'NoSuchFieldError','VirtualMachineError','LinkageError','NotImplementedError','PowerAssertionError'] as Set

    // =====================================================================
    // Emit: expressions
    // =====================================================================

    private String emitExpr(Expression e) {
        if (e == null) return 'undefined'
        if (e instanceof ConstantExpression) return emitConst(e)
        if (e instanceof VariableExpression) return emitVar(e)
        if (e instanceof DeclarationExpression) return emitDeclaration(e)
        if (e instanceof BinaryExpression) return emitBinary(e)
        if (e instanceof MethodCallExpression) return emitMethodCall(e)
        if (e instanceof StaticMethodCallExpression) return typeRef(simpleTypeName(e.ownerType.nameWithoutPackage)) + '.' + e.method + '(' + emitArgs(e.arguments) + ')'
        if (e instanceof PropertyExpression) return emitProperty(e)       // AttributeExpression too
        if (e instanceof ClosureExpression) return emitClosure(e)         // LambdaExpression too
        if (e instanceof ListExpression) return '[' + emitList(e.expressions) + ']'
        if (e instanceof MapExpression) return emitMap(e)                 // NamedArgumentListExpression too
        if (e instanceof ConstructorCallExpression) return emitCtorCall(e)
        if (e instanceof GStringExpression) return emitGString(e)
        emitOtherExpr(e)
    }

    /** The expression kinds that are not the everyday ones; kept apart so each method stays small enough to compile early. */
    private String emitOtherExpr(Expression e) {
        if (e instanceof ElvisOperatorExpression)
            return "((_e)=>D\$.truthy(_e)?_e:${emitExpr(e.falseExpression)})(${emitExpr(e.trueExpression)})".toString()
        if (e instanceof TernaryExpression)
            return '(' + boolExpr(e.booleanExpression.expression) + ' ? ' + emitExpr(e.trueExpression) + ' : ' + emitExpr(e.falseExpression) + ')'
        if (e instanceof NotExpression) return '!D$.truthy(' + emitExpr(e.expression) + ')'
        if (e instanceof BooleanExpression) return emitExpr(e.expression)
        if (e instanceof CastExpression) return emitCast(e)
        // Parenthesise the OPERAND. `-(-5)` emitted `(--5)`, which JS reads as the
        // decrement operator -> SyntaxError -- and one SyntaxError anywhere takes the
        // WHOLE bundle down, not just its own statement [v4m52]. A number literal negates
        // natively; anything else may be an object with its own negative() / positive().
        if (e instanceof UnaryMinusExpression)
            return isNumberConst(e.expression) ? '(-(' + emitExpr(e.expression) + '))' : 'D$.neg(' + emitExpr(e.expression) + ')'
        if (e instanceof UnaryPlusExpression)
            return isNumberConst(e.expression) ? '(+(' + emitExpr(e.expression) + '))' : 'D$.pos(' + emitExpr(e.expression) + ')'
        // ~/regex/ is a Pattern; ~n is the bitwise complement. Only a literal says which at
        // compile time, so everything else asks the runtime.
        if (e instanceof BitwiseNegationExpression) {
            def inner = e.expression
            if (inner instanceof GStringExpression || (inner instanceof ConstantExpression && ((ConstantExpression) inner).value instanceof String))
                return 'new RegExp(' + emitExpr(inner) + ')'
            return 'D$.bneg(' + emitExpr(inner) + ')'
        }
        if (e instanceof PostfixExpression) return emitIncDec(e.expression, e.operation.text, false)
        if (e instanceof PrefixExpression) return emitIncDec(e.expression, e.operation.text, true)
        if (e instanceof RangeExpression)
            return "D\$.range(${emitExpr(e.from)}, ${emitExpr(e.to)}, ${!e.exclusiveRight}${e.exclusiveLeft ? ', true' : ''})".toString()
        if (e instanceof SpreadExpression) return '...D$.iter(' + emitExpr(e.expression) + ')'
        if (e instanceof SpreadMapExpression) return emitExpr(e.expression)
        if (e instanceof ClassExpression) return typeRef(simpleTypeName(e.type.nameWithoutPackage))
        if (e instanceof ArrayExpression) return emitArray(e)
        if (e instanceof TupleExpression) return emitList(e.expressions)  // ArgumentListExpression too
        // `::` asks the runtime: a class may mean a static method, an unbound instance method
        // (String::toUpperCase) or a constructor (Box::new), and only the value tells.
        if (e instanceof MethodReferenceExpression) return "D\$.mref(${emitExpr(e.expression)}, ${emitExpr(e.methodName)})".toString()
        // .& method pointer -> bound function ref.
        if (e instanceof MethodPointerExpression) return "((..._a)=>(${emitExpr(e.expression)})[${emitExpr(e.methodName)}](..._a))".toString()
        if (e instanceof EmptyExpression) return ''
        return '/*TODO-expr:' + e.class.simpleName + '*/ undefined'
    }

    private String emitList(List<Expression> xs) {
        def sb = new StringBuilder()
        int n = xs.size()
        for (int i = 0; i < n; i++) { if (i > 0) sb.append(', '); sb.append(emitExpr(xs.get(i))) }
        sb.toString()
    }

    private static boolean isNumberConst(Expression e) {
        e instanceof ConstantExpression && ((ConstantExpression) e).value instanceof Number
    }

    private static final Set<String> WHOLE_PRIMITIVES = ['int', 'long', 'short', 'byte'] as Set<String>
    private static final Set<String> WHOLE_OPS = ['+', '-', '*', '%'] as Set<String>
    private static final Set<String> WHOLE_COMPARE = ['==', '!=', '<', '>', '<=', '>='] as Set<String>

    /**
     * Certainly a whole number: an integer literal, a local declared with a primitive whole type
     * in the function being emitted, or + - * % of two of those. JavaScript's own operators give
     * the same answer for these as the runtime helpers, which exist for everything else an
     * operand could be (decimals, strings, lists, dates, overloads).
     */
    private boolean isWhole(Expression e) {
        if (e instanceof ConstantExpression) { def v = ((ConstantExpression) e).value; return v instanceof Integer || v instanceof Long }
        if (e instanceof VariableExpression) { Set scope = _intLocals.get(((VariableExpression) e).name); return scope != null && scope.is(_curLocals) }
        if (e instanceof BinaryExpression) {
            def b = (BinaryExpression) e
            return WHOLE_OPS.contains(b.operation.text) && isWhole(b.leftExpression) && isWhole(b.rightExpression)
        }
        false
    }

    // Java classes Groovy code names directly; the runtime carries a small stand-in for each.
    private static final Set JAVA_SHIMS = ['Integer','Long','Short','Byte','Double','Float','Boolean','Character','BigDecimal',
        'BigInteger','System','Arrays','Collections','Objects','StringBuilder','StringBuffer','StringWriter','Closure'] as Set

    /** How a type is named in the emitted JavaScript. */
    private String typeRef(String n) {
        if (_allClassNames != null && _allClassNames.contains(n)) return n
        if (JAVA_SHIMS.contains(n)) return 'D$.J.' + n
        if (isExceptionName(n)) return 'D$.exc(' + jsStr(n) + ')'
        n
    }

    private static final Set INT_TYPES = ['int','Integer','long','Long','short','Short','byte','Byte','BigInteger'] as Set
    private static final Set NUM_TYPES = ['double','Double','float','Float','BigDecimal','Number'] as Set

    /**
     * {@code x as T} and {@code (T) x}. Only a conversion the target type itself defines is
     * emitted; an unknown type passes the value through.
     */
    private String emitCast(CastExpression e) {
        def t = e.type
        def inner = emitExpr(e.expression)
        if (t == null) return inner
        if (t.isArray()) return 'D$.asList(' + inner + ')'
        def n = simpleTypeName(t.nameWithoutPackage)
        // `x as Set` is a REAL JS Set -- the same value `new HashSet()` already
        // produced. A deduped Array made the two spellings disagree: `([] as Set)
        // << 'x' << 'x'` had size 2 [v4m58]. `'abc' as List` must still explode to
        // chars; dropping the cast made ([1,2,2] as Set) still [1, 2, 2] [v4m43].
        if (n == 'Set' || n == 'LinkedHashSet' || n == 'HashSet' || n == 'TreeSet' || n == 'SortedSet') return 'new Set(D$.asList(' + inner + '))'
        if (n == 'List' || n == 'ArrayList' || n == 'Collection' || n == 'LinkedList') return 'D$.asList(' + inner + ')'
        // A cast of a one-character string is its character code; `as int` parses it.
        if (INT_TYPES.contains(n)) return 'D$.asInt(' + inner + (e.coerce ? '' : ', true') + ')'
        if (NUM_TYPES.contains(n)) return 'D$.asNum(' + inner + ')'
        if (n == 'String') return 'D$.asStr(' + inner + ')'
        if (n == 'boolean' || n == 'Boolean') return 'D$.truthy(' + inner + ')'
        if (n == 'char' || n == 'Character') return 'D$.asChar(' + inner + ')'
        if (_allClassNames != null && _allClassNames.contains(n) && !(_traitNames?.contains(n)) && !(_ifaceNames?.contains(n)))
            return 'D$.asType(' + inner + ', ' + n + ')'
        inner
    }

    /** {@code new int[3]}, {@code new int[2][3]}, {@code new int[] {1, 2}}. */
    private String emitArray(ArrayExpression e) {
        if (e.sizeExpression) {
            def en = e.elementType?.name
            def zero = (en in ['int','long','short','byte','double','float','char']) ? '0' : (en == 'boolean' ? 'false' : 'null')
            return 'D$.arr([' + emitList(e.sizeExpression) + '], ' + zero + ')'
        }
        '[' + emitList(e.expressions ?: []) + ']'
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
        def known = resolveName(n)
        if (known != null) return known
        // Unknown bare name inside an instance method: grooscript emits gs.fs(name, this,
        // gSobject) -- dynamic this first (Vue proxy exposes scope data: AdminAuthComponent's
        // `if (allowRegistration)`), then owner, then global. Raw identifiers here are a
        // ReferenceError time bomb. Never for assignment targets (invalid LHS) or class names.
        // Inside a closure the closure's delegate is asked as well, which is what makes
        // `with { }`, `tap { }` and builder blocks resolve their bare names.
        if (!_varTarget && !_inStatic && _curClassName) {
            def dyn = _inClosure > 0 ? '_this$' : 'this'
            return "D\$.fs(${jsStr(n)}, ${dyn}, ${selfRef()}, ()=>${n}${delegable(n) ? ', ' + closureChain() : ''})".toString()
        }
        if (!_varTarget && !_curClassName && delegable(n))
            return "D\$.dg(${closureChain()}, ${jsStr(n)}, ()=>${n})".toString()
        return n
    }

    /** Whether a closure's delegate could own this bare name: not a host global, not a class-like name. */
    private boolean delegable(String n) {
        _clDepth > 0 && !JS_GLOBALS.contains(n) && !Character.isUpperCase(n.charAt(0))
    }

    /** What a bare name means when the emitter can tell, or null when only the runtime can. */
    private String resolveName(String n) {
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
        if (_allClassNames?.contains(n)) return n
        if (_scriptNames != null && _scriptNames.contains(n) && !(_clDepth > 0 && _bindingNames.contains(n))) return n
        if (JAVA_SHIMS.contains(n)) return 'D$.J.' + n
        if (_staticImports != null && _staticImports.containsKey(n)) return _staticImports.get(n)
        if (isExceptionName(n)) return 'D$.exc(' + jsStr(n) + ')'
        null
    }

    // Names the JavaScript host defines; a closure reads them directly rather than asking its delegate.
    private static final Set JS_GLOBALS = ['console','window','document','globalThis','navigator','location','localStorage',
        'sessionStorage','setTimeout','setInterval','clearTimeout','clearInterval','parseInt','parseFloat','isNaN','isFinite',
        'alert','confirm','fetch','require','module','exports','process','undefined','arguments','self','history','screen',
        'requestAnimationFrame','encodeURIComponent','decodeURIComponent','encodeURI','decodeURI','eval','performance'] as Set

    /** The enclosing closures, innermost first, for a delegate lookup. Marks each as needing its name. */
    private String closureChain() {
        for (int i = 0; i < _clDepth; i++) _clUsed.set(i, true)
        if (_clDepth == 1) return '_c1'
        '[' + (_clDepth..1).collect { '_c' + it }.join(', ') + ']'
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
        if (left instanceof TupleExpression) {
            // `_` is a placeholder (Groovy 5): it binds nothing, so it becomes a hole.
            def names = left.expressions.collect { it instanceof VariableExpression ? ((VariableExpression) it).name : emitExpr(it) }
            names.each { if (_curLocals != null && it != '_') _curLocals << it }
            return 'let [' + names.collect { it == '_' ? '' : it }.join(', ') + '] = D$.iter(' + emitExpr(e.rightExpression) + ')'
        }
        def name = left instanceof VariableExpression ? left.name : emitExpr(left)
        if (_curLocals != null && left instanceof VariableExpression) _curLocals << name
        def rhs = e.rightExpression
        if (rhs instanceof ConstructorCallExpression || (rhs instanceof ConstantExpression && ((ConstantExpression) rhs).value instanceof String)) _objLocals << name
        else _objLocals.remove(name)
        if (_curLocals != null && left instanceof VariableExpression && WHOLE_PRIMITIVES.contains(((VariableExpression) left).originType.name)) _intLocals.put(name, _curLocals)
        else _intLocals.remove(name)
        if (rhs instanceof EmptyExpression || rhs == null) return 'let ' + name
        return 'let ' + name + ' = ' + typedValue(left instanceof VariableExpression ? ((VariableExpression) left).originType : null, rhs)
    }

    /**
     * The value a typed declaration stores: {@code int n = 7 / 2} holds 3 and
     * {@code boolean ok = list} holds a boolean. A literal of the right kind is left alone.
     */
    private String typedValue(ClassNode type, Expression rhs) {
        def js = emitExpr(rhs)
        if (type == null || rhs instanceof ConstantExpression && ((ConstantExpression) rhs).value == null) return js
        def n = type.name
        if (INT_TYPES.contains(n) || n == 'java.lang.Integer' || n == 'java.lang.Long') {
            if (rhs instanceof ConstantExpression && (((ConstantExpression) rhs).value instanceof Integer || ((ConstantExpression) rhs).value instanceof Long)) return js
            return 'D$.asInt(' + js + ', true)'
        }
        if (n == 'boolean' || n == 'Boolean' || n == 'java.lang.Boolean') {
            if (rhs instanceof ConstantExpression && ((ConstantExpression) rhs).value instanceof Boolean) return js
            return 'D$.truthy(' + js + ')'
        }
        js
    }

    // Operators that are one runtime helper applied to both sides.
    private static final Map<String, String> BINARY_HELPERS = ['<<': 'leftShift', '+': 'plus', '-': 'minus', '*': 'multiply',
        '&': 'band', '|': 'bor', '^': 'bxor', '==': 'eq', '<=>': 'cmp', 'in': 'isIn', '=~': 'matcher', '**': 'power',
        // Groovy operator overloading on / % >> [v4m55]. Each helper fast-paths
        // `typeof a === 'number'`, so plain arithmetic is unaffected.
        '/': 'div', '%': 'mod', '>>': 'rightShift']

    private String emitBinary(BinaryExpression e) {
        Expression l = e.leftExpression
        Expression r = e.rightExpression
        if (isIndex(e)) return emitSubscript(e, l, r)
        String op = e.operation.text
        if ((WHOLE_OPS.contains(op) || WHOLE_COMPARE.contains(op)) && isWhole(l) && isWhole(r)) return '(' + emitExpr(l) + ' ' + op + ' ' + emitExpr(r) + ')'
        String helper = BINARY_HELPERS.get(op)
        if (helper != null) { String lj = emitExpr(l); return 'D$.' + helper + '(' + lj + ', ' + emitExpr(r) + ')' }
        if (op == '=') return emitAssign(l, r)
        if (COMPOUND_OPS.containsKey(op)) return emitCompoundAssign(op, l, r)
        if (op == '?=') return emitElvisAssign(l, r)
        emitOtherBinary(op, l, r)
    }

    private String emitSubscript(BinaryExpression e, Expression l, Expression r) {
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

    private String emitAssign(Expression l, Expression r) {
        // (a, b) = [b, a] -- the right side is built first, so a swap works.
        if (l instanceof TupleExpression) {
            return '[' + ((TupleExpression) l).expressions.collect { it instanceof VariableExpression ? emitVarTarget(it) : emitExpr(it) }.join(', ') +
                   '] = D$.iter(' + emitExpr(r) + ')'
        }
        // property WRITES on dynamic objects (Session, o broker) route via setProperty
        if (l instanceof PropertyExpression && !l.safe && !l.spreadSafe &&
            l.property instanceof ConstantExpression && l.propertyAsString != null &&
            !(l.propertyAsString in ['metaClass','class']) && !isDirectReceiver(l.objectExpression)) {
            return "D\$.pset(${emitExpr(((PropertyExpression) l).objectExpression)}, ${jsStr(((PropertyExpression) l).propertyAsString)}, ${emitExpr(r)})".toString()
        }
        // `this.metaClass = mc` is a WRITE, so the READ rewrites (metaClass ->
        // D$.metaClass(o), class -> D$.cls(o)) must not fire in lvalue position: the
        // emitted `D$.metaClass(this) = mc` is a SyntaxError that kills the whole
        // bundle. The pset branch above already skips these two names [v4m52].
        if (l instanceof PropertyExpression && !l.safe && !l.spreadSafe &&
            l.property instanceof ConstantExpression && (l.propertyAsString in ['metaClass','class'])) {
            return emitExpr(((PropertyExpression) l).objectExpression) + '.' + l.propertyAsString + ' = ' + emitExpr(r)
        }
        // Subscript lvalue: reads go through D$.getAt, but an assignment TARGET must
        // stay raw -- D$.getAt(m, k) = v does not parse [v4m46].
        if (l instanceof BinaryExpression && isIndex(l)) {
            return 'D$.putAt(' + emitExpr(l.leftExpression) + ', ' + emitExpr(l.rightExpression) + ', ' + emitExpr(r) + ')'
        }
        // Safe-navigation LVALUE: `a?.b = v` is legal Groovy and assigns only when a is
        // non-null. isDynPropLvalue deliberately excludes safe reads, so this fell through
        // to the raw fallback and emitted `D$.sp(a, 'b') = v` -- "invalid assignment
        // left-hand side". Villas-and-Hotels does `scope.organisation?._id = ...` [v4m49].
        if (l instanceof PropertyExpression && l.safe && !l.spreadSafe &&
            l.property instanceof ConstantExpression && l.propertyAsString != null) {
            def sp = jsStr(((PropertyExpression) l).propertyAsString)
            return "((_o,_v)=>{ if (_o != null) D\$.pset(_o, ${sp}, _v); return _v; })(${emitExpr(((PropertyExpression) l).objectExpression)}, ${emitExpr(r)})".toString()
        }
        if (l instanceof VariableExpression) {
            def vn = ((VariableExpression) l).name
            // A bare name nobody declared, assigned inside a closure: the delegate may own it.
            if (_clDepth > 0 && !_inStatic && resolveName(vn) == null && !JS_GLOBALS.contains(vn))
                return "D\$.dgset(${closureChain()}, ${jsStr(vn)}, ${emitExpr(r)}, (_v)=>${vn} = _v)".toString()
            return emitVarTarget(l) + ' = ' + typedValue(null, r)
        }
        return emitExpr(l) + ' = ' + emitExpr(r)
    }

    private String emitCompoundAssign(String op, Expression l, Expression r) {
        // Every compound assignment is its operator's helper applied to the old value, so
        // `list <<= x`, `set |= other` and an overloaded `+=` mean what the plain operator means.
        def helper = COMPOUND_OPS.get(op)
        // compound assign on a DYNAMIC property lvalue: D$.gp(o,p) += v is an invalid
        // assignment target -> desugar to single-eval gp/pset
        if (isDynPropLvalue(l)) {
            def p = jsStr(((PropertyExpression) l).propertyAsString)
            if (helper) {
                return "((_o)=>D\$.pset(_o, ${p}, D\$.${helper}(D\$.gp(_o, ${p}), (${emitExpr(r)}))))(${emitExpr(((PropertyExpression) l).objectExpression)})".toString()
            }
            return "((_o)=>D\$.pset(_o, ${p}, D\$.gp(_o, ${p}) ${op.substring(0, op.length() - 1)} (${emitExpr(r)})))(${emitExpr(((PropertyExpression) l).objectExpression)})".toString()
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
            return "((_o,_k)=>_o[_k] = D\$.getAt(_o, _k) ${op.substring(0, op.length() - 1)} (${emitExpr(r)}))(${_recv}, ${_key})".toString()
        }
        // `a?.b += v` -- same safe-navigation lvalue trap as plain `=` above [v4m49].
        if (l instanceof PropertyExpression && l.safe && !l.spreadSafe &&
            l.property instanceof ConstantExpression && l.propertyAsString != null) {
            def sp2 = jsStr(((PropertyExpression) l).propertyAsString)
            def rhs = helper ? "D\$.${helper}(D\$.gp(_o, ${sp2}), (${emitExpr(r)}))"
                             : "D\$.gp(_o, ${sp2}) ${op.substring(0, op.length() - 1)} (${emitExpr(r)})"
            return "((_o)=>{ if (_o == null) return null; var _v = ${rhs}; D\$.pset(_o, ${sp2}, _v); return _v; })(${emitExpr(((PropertyExpression) l).objectExpression)})".toString()
        }
        if (l instanceof VariableExpression && WHOLE_OPS.contains(op.substring(0, op.length() - 1)) && isWhole(l) && isWhole(r)) {
            return emitVarTarget(l) + ' ' + op + ' ' + emitExpr(r)
        }
        if (helper && l instanceof VariableExpression) {
            def t = emitVarTarget(l)
            return "${t} = D\$.${helper}(${t}, ${emitExpr(r)})".toString()
        }
        if (l instanceof VariableExpression) return emitVarTarget(l) + ' ' + op + ' ' + emitExpr(r)
        return emitExpr(l) + ' ' + op + ' ' + emitExpr(r)
    }

    private String emitElvisAssign(Expression l, Expression r) {
        // Groovy elvis-assignment `a ?= b` == `a = a ?: b` (Groovy-truth). NOT emitted as
        // `??=` (ES2021, absent until iOS 13.4) -- desugar to a truthy ternary so it stays
        // old-WebView safe. Dynamic-property lvalue routes through gp/pset (single-eval).
        if (isDynPropLvalue(l)) {
            def p = jsStr(((PropertyExpression) l).propertyAsString)
            return "((_o)=>D\$.truthy(D\$.gp(_o, ${p})) ? D\$.gp(_o, ${p}) : D\$.pset(_o, ${p}, ${emitExpr(r)}))(${emitExpr(((PropertyExpression) l).objectExpression)})".toString()
        }
        def t = (l instanceof VariableExpression) ? emitVarTarget(l) : emitExpr(l)
        return "${t} = D\$.truthy(${t}) ? ${t} : ${emitExpr(r)}".toString()
    }

    private String emitOtherBinary(String op, Expression l, Expression r) {
        if (op == '&&') return '(' + boolExpr(l) + ' && ' + boolExpr(r) + ')'
        if (op == '||') return '(' + boolExpr(l) + ' || ' + boolExpr(r) + ')'
        if (op == '==>') return '(!' + boolExpr(l) + ' || ' + boolExpr(r) + ')'
        // A comparison against a number literal is JavaScript's own; any other may be between
        // Comparable objects, dates or nulls, which is the runtime's to order.
        if (op == '<' || op == '>' || op == '<=' || op == '>=') {
            if (isNumberConst(l) || isNumberConst(r)) return '(' + emitExpr(l) + ' ' + op + ' ' + emitExpr(r) + ')'
            def fn = op == '<' ? 'lt' : (op == '>' ? 'gt' : (op == '<=' ? 'le' : 'ge'))
            return "D\$.${fn}(${emitExpr(l)}, ${emitExpr(r)})".toString()
        }
        if (op == '!=') return "!D\$.eq(${emitExpr(l)}, ${emitExpr(r)})".toString()
        if (op == '===') return emitExpr(l) + ' === ' + emitExpr(r)
        if (op == '!==') return emitExpr(l) + ' !== ' + emitExpr(r)
        if (op == '!in') return "!D\$.isIn(${emitExpr(l)}, ${emitExpr(r)})".toString()
        if (op == 'instanceof') return emitInstanceOf(l, r, false)
        if (op == '!instanceof') return emitInstanceOf(l, r, true)
        if (op == '?:') return "((_e)=>D\$.truthy(_e)?_e:${emitExpr(r)})(${emitExpr(l)})".toString()
        if (op == '==~') { String rj = emitExpr(r); return "new RegExp('^'+(${rj} instanceof RegExp ? ${rj}.source : ${rj})+'\$').test(${emitExpr(l)})".toString() }
        return '(' + emitExpr(l) + ' ' + op + ' ' + emitExpr(r) + ')'
    }

    /** Groovy instanceof: primitives/collections by runtime shape; user classes natively. */
    private String emitInstanceOf(Expression l, Expression r, boolean negate) {
        def lj = emitExpr(l)
        // `x instanceof String s` (Groovy 5) also binds s. It is declared ahead of the
        // statement, because JavaScript cannot declare inside an expression.
        if (r instanceof DeclarationExpression) {
            def v = (VariableExpression) ((DeclarationExpression) r).leftExpression
            if (_curLocals != null) _curLocals << v.name
            if (!_pendingVars.contains(v.name)) _pendingVars << v.name
            return (negate ? '!' : '') + instanceOfJs('(' + v.name + ' = ' + lj + ')', simpleTypeName(v.originType.nameWithoutPackage))
        }
        def name = (r instanceof ClassExpression) ? simpleTypeName(r.type.nameWithoutPackage) :
                   (r instanceof VariableExpression ? ((VariableExpression) r).name : emitExpr(r))
        (negate ? '!' : '') + instanceOfJs(lj, name)
    }

    /** The JavaScript test for "this value is a {@code name}". */
    private String instanceOfJs(String lj, String name) {
        if (_traitNames?.contains(name) || _ifaceNames?.contains(name)) {
            // A trait/interface has no JS class to test against -- ask the registry [v4m53].
            return "D\$.isa(${lj}, ${jsStr(name)})".toString()
        }
        if (_allClassNames?.contains(name)) return "(${lj} instanceof ${name})".toString()
        if (BUILTIN_TYPES.contains(name) || isExceptionName(name)) return "D\$.isa(${lj}, ${jsStr(name)})".toString()
        "D\$.isa(${lj}, ${jsStr(name)}, (typeof ${name} !== 'undefined' ? ${name} : null))".toString()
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
        // obj.@field reads the field itself, past any getter.
        if (e instanceof AttributeExpression) return e.safe ? "((_o)=>_o == null ? null : _o.${prop})(${obj})".toString() : obj + '.' + prop
        if (prop == 'metaClass') return "D\$.metaClass(${obj})".toString()
        if (prop == 'class') return "D\$.cls(${obj})".toString()
        // Safe-nav (obj?.prop) via D$.sp -- iOS 13.0 WKWebView has no optional chaining.
        if (e.safe) return 'D$.sp(' + obj + ', ' + jsStr(prop) + ')'
        // this/super/class-name receivers: direct (Groovy field semantics inside the class,
        // statics, and no getProperty recursion). Everything else: D$.gp dynamic dispatch,
        // because objects like the o broker and Session intercept reads via getProperty.
        if (isDirectReceiver(e.objectExpression)) {
            // Foo.simpleName / Foo.name: a JS class carries its own name.
            if ((prop == 'simpleName' || prop == 'name') && objE instanceof VariableExpression && _allClassNames?.contains(((VariableExpression) objE).name)) return obj + '.name'
            // this.x where x has no field but does have a getter is the getter.
            if (objE instanceof VariableExpression && ((VariableExpression) objE).name == 'this' && _curFields != null && !_curFields.contains(prop) && _curMethods != null) {
                def cap = prop.capitalize()
                if (_curMethods.contains('get' + cap)) return obj + '.get' + cap + '()'
                if (_curMethods.contains('is' + cap)) return obj + '.is' + cap + '()'
            }
            return obj + '.' + prop
        }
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
        if (!(l instanceof PropertyExpression)) return false
        PropertyExpression p = (PropertyExpression) l
        String n = p.propertyAsString
        !p.safe && !p.spreadSafe && p.property instanceof ConstantExpression && n != null &&
            n != 'metaClass' && n != 'class' && !isDirectReceiver(p.objectExpression)
    }

    /** ++/-- with dynamic-property desugaring (D$.gp(o,p)++ is not a valid reference). */
    private String emitIncDec(Expression inner, String opTxt, boolean prefix) {
        if ((opTxt == '++' || opTxt == '--') && isDynPropLvalue(inner)) {
            def p = jsStr(((PropertyExpression) inner).propertyAsString)
            def d = (opTxt == '++') ? '+ 1' : '- 1'
            def ret = prefix ? '_v ' + d : '_v'
            return "((_o)=>{var _v = D\$.gp(_o, ${p}); D\$.pset(_o, ${p}, _v ${d}); return ${ret};})(${emitExpr(((PropertyExpression) inner).objectExpression)})".toString()
        }
        // Same v4m45 regression for ++/--: `list[i]++` became `D$.getAt(list, i)++` [v4m48].
        if ((opTxt == '++' || opTxt == '--') && inner instanceof BinaryExpression &&
            isIndex(inner)) {
            def d = (opTxt == '++') ? '+ 1' : '- 1'
            def ret = prefix ? '_v ' + d : '_v'
            return "((_o,_k)=>{var _v = D\$.getAt(_o, _k); _o[_k] = _v ${d}; return ${ret};})(${emitExpr(inner.leftExpression)}, ${emitExpr(inner.rightExpression)})".toString()
        }
        def tgt = (inner instanceof VariableExpression) ? emitVarTarget(inner) : emitExpr(inner)
        // A local holding an object or a string steps through next() / previous().
        if (inner instanceof VariableExpression && _objLocals.contains(((VariableExpression) inner).name) && (opTxt == '++' || opTxt == '--')) {
            def h = opTxt == '++' ? 'D$.next' : 'D$.prev'
            return prefix ? "(${tgt} = ${h}(${tgt}))".toString() : "((_v) => (${tgt} = ${h}(_v), _v))(${tgt})".toString()
        }
        prefix ? (opTxt + tgt) : (tgt + opTxt)
    }

    private String emitClosure(Expression e) {
        Parameter[] params = ((ClosureExpression) e).parameters
        String ps
        List<String> paramNames
        if (params == null) { ps = '()'; paramNames = [] }               // { -> ... } : explicitly no params
        else if (params.length == 0) { ps = '(it)'; paramNames = ['it'] } // { ... } : implicit `it`
        else {
            // `_` may repeat (Groovy 5 placeholder); JavaScript wants each parameter named once.
            int holes = 0
            paramNames = params.collect { Parameter p -> p.name == '_' ? (holes++ == 0 ? '_' : '_$' + holes) : p.name }
            def parts = []
            params.eachWithIndex { Parameter p, int i ->
                def nm = paramNames[i]
                if (i == params.length - 1 && p.type?.isArray()) parts << '...' + nm
                else parts << (p.initialExpression != null ? "${nm} = ${emitExpr(p.initialExpression)}".toString() : nm)
            }
            ps = '(' + parts.join(', ') + ')'
        }
        // Emitted as `function` (NOT arrow): grooscript closures keep DYNAMIC `this` (Vue
        // invokes hooks with its proxy), while implicit field refs resolve via _self.
        def savedLocals = _curLocals
        _curLocals = new HashSet(_curLocals ?: [])
        _curLocals.addAll(paramNames)
        _inClosure++
        _clDepth++
        _clUsed << false
        def savedAsync = _inAsync
        def code = ((ClosureExpression) e).code
        _inAsync = hasAwait(code) ? 1 : 0
        def fk = _inAsync ? 'async function' : 'function'
        try {
            List<Statement> stmts = (code instanceof BlockStatement) ? ((BlockStatement) code).statements : [code]
            def pro = "const _this\$ = (this === undefined || this === globalThis) ? _self : this;"
            if (stmts.size() == 1 && stmts[0] instanceof ExpressionStatement && !(((ExpressionStatement) stmts[0]).expression instanceof DeclarationExpression)) {
                def bodyJs = emitExpr(((ExpressionStatement) stmts[0]).expression)
                return fk + closureName() + ps + ' { ' + pro + ' return ' + bodyJs + '; }'
            }
            def saved = swapBuffer()
            _indentN++
            line(pro)
            int n = stmts.size()
            for (int i = 0; i < n; i++) {
                trackLocals(stmts[i])
                emitStmt(stmts[i], i == n - 1)   // the last statement's value is the closure's
            }
            _indentN--
            def body = restoreBuffer(saved)
            return fk + closureName() + ps + ' {\n' + body + indentStr() + '}'
        } finally {
            _clUsed.remove(_clUsed.size() - 1)
            _clDepth--
            _inClosure--
            _inAsync = savedAsync
            _curLocals = savedLocals
        }
    }

    /** {@code  _cN} when something in the closure being closed referred to it by name. */
    private String closureName() { _clUsed[_clDepth - 1] ? ' _c' + _clDepth : '' }

    private String emitMap(MapExpression e) {
        if (e.mapEntryExpressions.isEmpty()) return '{}'
        def entries = e.mapEntryExpressions.collect { ent ->
            def k = ent.keyExpression
            if (k instanceof SpreadMapExpression) return '...' + emitExpr(ent.valueExpression)   // [*: other, a: 1]
            String key
            if (k instanceof ConstantExpression && ((ConstantExpression) k).value instanceof String && (((ConstantExpression) k).value ==~ /[A-Za-z_\$][A-Za-z0-9_\$]*/)) key = (String) ((ConstantExpression) k).value
            else key = '[' + emitExpr(k) + ']'
            key + ': ' + emitExpr(ent.valueExpression)
        }
        return '{' + entries.join(', ') + '}'
    }

    private String emitCtorCall(ConstructorCallExpression e) {
        if (e.usingAnonymousInnerClass) return emitAnonymousClass(e)
        def t = simpleTypeName(e.type.nameWithoutPackage)
        boolean own = _allClassNames?.contains(t)
        if (!own) {
            if (t == 'ArrayList' || t == 'LinkedList') return e.arguments instanceof TupleExpression && ((TupleExpression) e.arguments).expressions ? 'D$.asList(' + emitArgs(e.arguments) + ')' : '[]'
            if (t == 'HashMap' || t == 'LinkedHashMap' || t == 'TreeMap') return e.arguments instanceof TupleExpression && ((TupleExpression) e.arguments).expressions ? 'Object.assign({}, ' + emitArgs(e.arguments) + ')' : '{}'
            if (t == 'HashSet' || t == 'TreeSet' || t == 'LinkedHashSet') return 'new Set(' + emitArgs(e.arguments) + ')'
            if (t == 'Date') return 'new Date(' + emitArgs(e.arguments) + ')'
            if (t == 'Object') return '{}'
            // Java's Error keeps its JavaScript namesake; every other throwable is built by the
            // runtime, so a typed catch can tell an IllegalStateException from an IOException.
            if (isExceptionName(t)) return 'new (D$.exc(' + jsStr(t) + '))(' + emitArgs(e.arguments) + ')'
            if (INT_TYPES.contains(t)) return 'D$.asInt(' + emitArgs(e.arguments) + ')'
            if (NUM_TYPES.contains(t)) return 'D$.asNum(' + emitArgs(e.arguments) + ')'
            if (t == 'String') return 'D$.asStr(' + (emitArgs(e.arguments) ?: '""') + ')'
            if (JAVA_SHIMS.contains(t)) return 'new D$.J.' + t + '(' + emitArgs(e.arguments) + ')'
        }
        // named-args ctor: new Foo(a: 1) -> assign props after construct. A record has no
        // setters, so its named arguments are put in component order instead.
        def args = e.arguments
        if (args instanceof TupleExpression && args.expressions.size() == 1 &&
            args.expressions[0] instanceof NamedArgumentListExpression && own) {
            def named = (NamedArgumentListExpression) args.expressions[0]
            def cn = (ClassNode) _classNodesByName?.get(t)
            if (cn != null && isRecord(cn)) {
                def byName = [:]
                named.mapEntryExpressions.each { byName[it.keyExpression.text] = it.valueExpression }
                return newObject(t, recordComponents(cn).collect { byName.containsKey(it) ? emitExpr((Expression) byName[it]) : 'null' }.join(', '))
            }
            return "Object.assign(${newObject(t, '')}, ${emitExpr(named)})".toString()
        }
        return own ? newObject(t, emitArgs(e.arguments)) : 'new ' + t + '(' + emitArgs(e.arguments) + ')'
    }

    /**
     * {@code new T(args)} for a class of this bundle. A non-static inner class is handed the
     * instance that creates it, which is how its methods reach the outer fields.
     */
    private String newObject(String t, String args) {
        def cn = (ClassNode) _classNodesByName?.get(t)
        if (cn != null && isInnerOf(cn, _curClassName) && !_inStatic)
            return 'D$.inner(' + selfRef() + ', () => new ' + t + '(' + args + '))'
        'new ' + t + '(' + args + ')'
    }

    /** True when {@code cn} is a non-static class nested in the class named {@code outer}. */
    private boolean isInnerOf(ClassNode cn, String outer) {
        if (outer == null || cn.outerClass == null || (cn.modifiers & 0x0008) != 0 || cn.isEnum() || cn.isInterface()) return false
        simpleClassName(cn.outerClass) == outer
    }

    /**
     * {@code new Base(args) { ... }}. Emitted where it is written, as a class expression, so
     * its methods close over the surrounding locals the way the Groovy ones do.
     */
    private String emitAnonymousClass(ConstructorCallExpression e) {
        def cn = e.type
        def parent = cn.superClass
        def pn = parent != null ? simpleTypeName(parent.nameWithoutPackage) : null
        List<String> ifaces = new ArrayList<String>()
        for (ClassNode i : cn.interfaces) ifaces << simpleTypeName(i.nameWithoutPackage)
        // `new Greeter() { }` on an interface: the parser cannot tell, and records it as the superclass.
        if (pn != null && (_ifaceNames?.contains(pn) || _traitNames?.contains(pn))) { ifaces << pn; pn = null }
        else if (pn != null && !_allClassNames?.contains(pn) && !isExceptionName(pn)) { if (pn != 'Object') ifaces << pn; pn = null }
        def outerSelf = _curClassName != null && !_inStatic ? selfRef() : 'null'
        def cls = classExpr(cn, '_A' + (++_anonN), pn, ifaces)
        'D$.inner(' + outerSelf + ', () => new (' + cls + ')(' + emitArgs(e.arguments) + '))'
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
            String sa = emitList(e.arguments instanceof TupleExpression ? ((TupleExpression) e.arguments).expressions : new ArrayList<Expression>())
            return "((${emitExpr(objE)}) || []).map((_x) => _x == null ? null : D\$.mc(_x, ${jsStr(((ConstantExpression) methodE).value.toString())}, [${sa}]))".toString()
        }
        boolean isThisImplicit = e.implicitThis || (objE instanceof VariableExpression && ((VariableExpression) objE).name == 'this')
        List<Expression> args = e.arguments instanceof TupleExpression ? ((TupleExpression) e.arguments).expressions : new ArrayList<Expression>()

        // dynamic method name: obj."${name}"(args) -> D$.mc (o-broker proxies dispatch
        // dynamic names through methodMissing, e.g. o.log."${callName}"(msg))
        if (!(methodE instanceof ConstantExpression)) {
            def obj = emitExpr(objE)
            return "D\$.mc(${obj}, ${emitExpr(methodE)}, [${emitList(args)}])".toString()
        }
        String method = e.methodAsString

        // Raw-JS `function(){...}` idiom: Groovy parses it as a call to a method named `function`
        // with a trailing closure -- emit the closure directly (the `function` keyword in call
        // position is a JS syntax error). Real @GsNative bodies bypass this (verbatim emit).
        if (method == 'function') {
            Expression cl = args.find { it instanceof ClosureExpression }
            return cl != null ? emitClosure(cl) : '(function(){})'
        }

        // grooscript nativeJs("expr") in expression position -> the raw JS, parenthesized
        if (method == 'nativeJs') {
            if (args && args[0] instanceof ConstantExpression && ((ConstantExpression) args[0]).value instanceof String) {
                return '(' + ((ConstantExpression) args[0]).value + ')'
            }
            return args ? emitExpr(args[0]) : 'undefined'
        }

        // println keeps its own console.log call, so the browser console still names the
        // source line. print and printf write no newline: the runtime holds the text until one arrives.
        if (isThisImplicit && method == 'println' && !knownCallable(method)) {
            return 'console.log(' + (args ? args.collect { 'D$.str(' + emitExpr(it) + ')' }.join(', ') : '') + ')'
        }
        if (isThisImplicit && method == 'print' && !knownCallable(method)) return 'D$.print(D$.str(' + (args ? emitExpr(args[0]) : '""') + '))'
        if (isThisImplicit && method == 'printf' && args && !knownCallable(method)) return 'D$.print(D$.fmt(' + emitExpr(args[0]) + ', [' + emitList(args.drop(1)) + ']))'
        if (isThisImplicit && method == 'sprintf' && args && !knownCallable(method)) return 'D$.fmt(' + emitExpr(args[0]) + ', [' + emitList(args.drop(1)) + '])'

        // A.super.m() in a class implementing trait A: that trait's own m, kept under a
        // local name when the trait was mixed in.
        if (objE instanceof PropertyExpression && ((PropertyExpression) objE).propertyAsString == 'super' &&
            ((PropertyExpression) objE).objectExpression instanceof VariableExpression &&
            _traitNames?.contains(((VariableExpression) ((PropertyExpression) objE).objectExpression).name)) {
            def tn = ((VariableExpression) ((PropertyExpression) objE).objectExpression).name
            def a = emitList(args)
            return "_ts\$${tn}\$${method}.call(${_inClosure > 0 ? '_this$' : 'this'}${a ? ', ' + a : ''})".toString()
        }

        isThisImplicit ? emitImplicitCall(method, args) : emitReceiverCall(e, method, objE, args)
    }

    /**
     * An implicit-this call: a known instance method inside a class -> this.m(); a static
     * method -> ClassName.m() (ES6 statics are NOT on the prototype, and in static
     * initializers/methods top-level `this` is not the class); otherwise a script-level
     * function or a closure-valued local -> bare m().
     */
    private String emitImplicitCall(String method, List<Expression> args) {
        if (method == 'getClass') return 'D$.cls(this)'
        // locals/params shadow methods (Groovy scoping): a method `callback(callback)`
        // calling `callback()` must invoke the PARAM, not recurse into itself
        if (_curLocals && _curLocals.contains(method)) {
            return method + '(' + emitList(args) + ')'
        }
        if (_curStaticMethods && _curStaticMethods.contains(method)) {
            return _curClassName + '.' + method + '(' + emitList(args) + ')'
        }
        if (!_inStatic && _curMethods && _curMethods.contains(method)) {
            return selfRef() + '.' + method + '(' + emitList(args) + ')'
        }
        // A record's x() is its component x: one JS property cannot be both the value and its accessor.
        if (_curRecord != null && !args && !_inStatic && recordComponents(_curRecord).contains(method)) return selfRef() + '.' + method
        // closure-valued fields called like methods (e.g. `static checkVersion = { cb -> }`)
        if (_curStaticFields && _curStaticFields.contains(method)) {
            return _curClassName + '.' + method + '(' + emitList(args) + ')'
        }
        if (!_inStatic && _curFields && _curFields.contains(method)) {
            return selfRef() + '.' + method + '(' + emitList(args) + ')'
        }
        if (_scriptNames != null && _scriptNames.contains(method)) return method + '(' + emitList(args) + ')'
        if (_staticImports != null && _staticImports.containsKey(method)) return _staticImports.get(method) + '(' + emitList(args) + ')'
        emitUnknownCall(method, args)
    }

    /** An implicit-this call to a name the emitter cannot place: only the runtime can say whose it is. */
    private String emitUnknownCall(String method, List<Expression> args) {
        // call(...) inside a closure is the closure calling itself.
        if (method == 'call' && _clDepth > 0) { _clUsed.set(_clDepth - 1, true); return '_c' + _clDepth + '(' + emitList(args) + ')' }
        // An unknown call inside a closure may belong to its delegate (builders, with { }).
        if (_clDepth > 0 && !_inStatic && !JS_GLOBALS.contains(method)) {
            def dynRecv = _curClassName ? (_inClosure > 0 ? '_this$' : 'this') : 'null'
            return "D\$.dgc(${closureChain()}, ${jsStr(method)}, [${emitList(args)}], typeof ${method} === 'function' ? ${method} : null, ${dynRecv})".toString()
        }
        // Unknown implicit-this call INSIDE a class: prefer a real script-level function,
        // otherwise dispatch through the object so methodMissing sees it -- Groovy's rule,
        // and what the o-broker proxies and any methodMissing class depend on. A bare call
        // was a hard ReferenceError instead. `typeof` on an undeclared name is safe; at
        // script level there is no `this` to dispatch on, so the bare call stays [v4m54].
        if (_curClassName && !_inStatic) {
            def aa = emitList(args)
            def dyn = _inClosure > 0 ? '_this$' : 'this'
            return "(typeof ${method} === 'function' ? ${method}(${aa}) : D\$.mc(${dyn}, ${jsStr(method)}, [${aa}]))".toString()
        }
        // `import static T.*`: a name nothing here defines may be one of T's.
        if (_staticStars && !JS_GLOBALS.contains(method))
            return "D\$.simp(${jsStr(method)}, typeof ${method} === 'function' ? ${method} : null, [${_staticStars.join(', ')}])(${emitList(args)})".toString()
        return method + '(' + emitList(args) + ')'
    }

    /** A call on an explicit receiver. */
    private String emitReceiverCall(MethodCallExpression e, String method, Expression objE, List<Expression> args) {
        String obj = emitExpr(objE)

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
        if (GDK_ROUTED.contains(method) && !(objE instanceof ClassExpression) &&
            !(objE instanceof VariableExpression && JAVA_SHIMS.contains(((VariableExpression) objE).name) && !(_curLocals?.contains(((VariableExpression) objE).name)))) {
            if (method == 'getClass') return gdkCall(e.safe, obj, 'D$.cls(@R@)')
            if (method == 'toString') return gdkCall(e.safe, obj, 'D$.str(@R@)')
            // Groovy String.length() -> D$.size (JS .length is a property)
            if (method == 'length' || method == 'size') return gdkCall(e.safe, obj, 'D$.size(@R@)')
            // (s =~ p).find() is Matcher.find(), a boolean -- not collection find
            if (method == 'find' && !args && objE instanceof BinaryExpression && ((BinaryExpression) objE).operation.text == '=~') return "(${obj}.length > 0)".toString()
            String a = emitList(args)
            return gdkCall(e.safe, obj, "D\$.${method}(@R@${a ? ', ' + a : ''})".toString())
        }

        // generic call: direct for super/this/class receivers; otherwise runtime dispatch via
        // D$.mc (real method -> methodMissing -> getProperty-returned closure) -- the o broker's
        // service proxies (OObject) depend on methodMissing for every remote call.
        if (objE instanceof VariableExpression && ((VariableExpression) objE).name == 'super') {
            // methods are per-instance closures (gs architecture) -- `super` is illegal there;
            // parent versions are captured in _super$ before the child reassigns them
            if (_inClosure > 0) {
                def a = emitList(args)
                return "((_super\$.${method} || _self.${method}).call(_this\$${a ? ', ' + a : ''}))".toString()
            }
            return 'super.' + method + '(' + emitList(args) + ')'
        }
        // Groovy Date.parse(pattern, text): JS Date.parse ignores the 2nd arg and returns
        // millis, so the 2-arg static form was silently wrong. Route it to D$.dparse [v4m37].
        if (objE instanceof ClassExpression && simpleTypeName(((ClassExpression) objE).type.nameWithoutPackage) == 'Date' &&
            method == 'parse' && e.arguments instanceof ArgumentListExpression &&
            ((ArgumentListExpression) e.arguments).expressions.size() == 2) {
            return "D\$.dparse(${emitList(args)})".toString()
        }
        if (isDirectReceiver(objE)) {
            if (e.safe) return "((_r)=>(_r==null?null:_r.${method}(${emitList(args)})))(${obj})".toString()
            return obj + '.' + method + '(' + emitList(args) + ')'
        }
        def argsArr = '[' + emitList(args) + ']'
        if (e.safe) return "((_r)=>(_r==null?null:D\$.mc(_r, ${jsStr(method)}, ${argsArr})))(${obj})".toString()
        return "D\$.mc(${obj}, ${jsStr(method)}, ${argsArr})".toString()
    }

    /** A GDK helper call on receiver {@code obj}; a safe call (a?.size()) is null when the receiver is. */
    private static String gdkCall(boolean safe, String obj, String body) {
        safe ? "((_r)=>(_r==null?null:${body}))(${obj})".toString().replace('@R@', '_r') : body.replace('@R@', obj)
    }

    private String emitArgs(Expression args) {
        args instanceof TupleExpression ? emitList(((TupleExpression) args).expressions) : ''
    }

    /** True when the user's own code defines this name as something callable, which then wins over a built-in. */
    private boolean knownCallable(String n) {
        (_curLocals != null && _curLocals.contains(n)) || (_curMethods != null && _curMethods.contains(n)) ||
            (_curStaticMethods != null && _curStaticMethods.contains(n)) || (_scriptNames != null && _scriptNames.contains(n))
    }

    private void emitScriptMethod(MethodNode m, String jsName = null) {
        useModuleOf(m.declaringClass)
        def params = paramList(m.parameters)
        def savedAsync = _inAsync
        _inAsync = hasAwait(m.code) ? 1 : 0
        line("${_inAsync ? 'async ' : ''}function ${jsName ?: m.name}(${params}) {".toString())
        _indentN++
        def savedLocals = _curLocals
        _curLocals = new HashSet(m.parameters*.name)
        emitBody(m.code, !isVoidReturn(m))
        _curLocals = savedLocals
        _indentN--
        line('}')
        _inAsync = savedAsync
    }

    /**
     * Script-level methods. JavaScript keeps one function per name, so methods that share a
     * name are emitted side by side and a dispatcher picks one by argument count and type.
     */
    private void emitScriptMethods(List<MethodNode> ms) {
        ms.groupBy { it.name }.each { String name, List<MethodNode> g ->
            if (g.size() == 1) { emitScriptMethod(g[0]); return }
            def sigs = []
            g.eachWithIndex { MethodNode m, int i -> emitScriptMethod(m, name + '$' + i); sigs << sigJs(m.parameters, name + '$' + i) }
            line("function ${name}(...a) { return (${name}.\$ov || (${name}.\$ov = D\$.ovl([${sigs.join(', ')}]))).apply(this, a); }".toString())
        }
    }

    /** One overload for D$.ovl: [fewest arguments, most (-1 = any), a type per parameter, the function]. */
    private String sigJs(Parameter[] ps, String fnJs) {
        int max = ps.length
        int min = 0
        ps.each { if (it.initialExpression == null) min++ }
        boolean varargs = max > 0 && ps[max - 1].type?.isArray()
        if (varargs && min > 0) min--
        "[${min}, ${varargs ? -1 : max}, [${ps.collect { typeToken(it.type) }.join(', ')}], ${fnJs}]".toString()
    }

    private static final Map<String, String> PRIMITIVE_BOX = [int: 'Integer', long: 'Long', short: 'Short', byte: 'Byte',
        double: 'Double', float: 'Float', boolean: 'Boolean', char: 'String']

    /**
     * What a declared parameter type lets a dispatcher test: a name D$.isa knows, a thunk to a
     * class of this bundle (a thunk, because the class may be declared further down), or null.
     */
    private String typeToken(ClassNode t) {
        if (t == null || t.isArray()) return 'null'
        def n = simpleTypeName(t.nameWithoutPackage)
        if (PRIMITIVE_BOX.containsKey(n)) return jsStr(PRIMITIVE_BOX.get(n))
        if (n == 'Object') return 'null'
        if (_traitNames?.contains(n) || _ifaceNames?.contains(n)) return jsStr(n)
        if (_allClassNames?.contains(n)) return '()=>' + n
        (BUILTIN_TYPES.contains(n) || isExceptionName(n)) ? jsStr(n) : 'null'
    }

    /** The JavaScript test that argument {@code argJs} fits parameter {@code p}, or null when p takes anything. */
    private String argTest(Parameter p, String argJs) {
        def tok = typeToken(p.type)
        if (tok == 'null') return null
        tok.startsWith('()=>') ? "(${argJs} == null || ${argJs} instanceof ${tok.substring(4)})".toString()
                               : "(${argJs} == null || D\$.isa(${argJs}, ${tok}))".toString()
    }

    /** Statements of a method body; the last one returns its value when the method returns one. */
    private void emitBody(Statement code, boolean implicitReturn) {
        List<Statement> stmts = code instanceof BlockStatement ? ((BlockStatement) code).statements : (code != null ? [code] : [])
        int n = stmts.size()
        for (int i = 0; i < n; i++) {
            trackLocals(stmts[i])
            emitStmt(stmts[i], implicitReturn && i == n - 1)
        }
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
        if (((MethodCallExpression) e).methodAsString != 'nativeJs') return false
        def mc = (MethodCallExpression) e
        if (!(mc.arguments instanceof TupleExpression)) return false
        List<Expression> args = ((TupleExpression) mc.arguments).expressions
        return args && args[0] instanceof ConstantExpression && ((ConstantExpression) args[0]).value instanceof String
    }

    private String nativeJsRaw(MethodCallExpression e) {
        ((ConstantExpression) ((TupleExpression) e.arguments).expressions[0]).value.toString()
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
     * A type whose members are copied into its implementors: a trait, or an interface that
     * carries default methods, static methods or constants.
     */
    private boolean isMixin(ClassNode cn) {
        isTrait(cn) || (cn.isInterface() && (cn.methods.any { it.code != null && !it.abstract && !it.synthetic } ||
                                             cn.fields.any { it.static && it.initialValueExpression != null }))
    }

    /** An interface with something static on it is emitted as a class, so Iface.CONSTANT has somewhere to live. */
    private boolean hasStatics(ClassNode cn) {
        cn.fields.any { it.static && it.initialValueExpression != null } || cn.methods.any { it.static && !it.synthetic && it.code != null }
    }

    private boolean isRecord(ClassNode cn) {
        cn.annotations?.any { it.classNode?.nameWithoutPackage == 'RecordType' }
    }

    /** A record's components, in declaration order. */
    private List<String> recordComponents(ClassNode cn) {
        cn.properties.findAll { !it.static }*.name
    }

    /**
     * Traits this class receives, in INSTALL order (earliest first, so a later trait -- and
     * finally the class's own member -- overwrites an earlier one). Groovy: the last trait
     * declared wins, and the implementing class beats every trait. A trait may itself implement
     * traits, so this is transitive. Superclass traits are deliberately NOT included: the parent
     * constructor installs its own via super.$gsBind(), and the child then overwrites.
     */
    private List<ClassNode> traitsOf(ClassNode cn) {
        List<ClassNode> out = new ArrayList<ClassNode>()
        walkTraits(cn, out, new HashSet<String>())
        out
    }

    private void walkTraits(ClassNode c, List<ClassNode> out, Set<String> seen) {
        if (c == null) return
        // `trait B extends A` puts A on superClass, NOT on interfaces -- at CONVERSION a
        // trait is still an ordinary ClassNode. Following only interfaces missed the whole
        // parent trait, so its members vanished silently [v4m54]. The isMixin guard keeps a
        // real superclass out: that one installs its own members via super.$gsBind().
        String sup = simpleTypeName(c.superClass?.nameWithoutPackage)
        ClassNode sn = sup ? _classNodesByName?.get(sup) : null
        if (sn != null && isMixin(sn) && seen.add(sup)) { walkTraits(sn, out, seen); out << sn }
        for (ClassNode i : c.interfaces) {
            String nm = simpleTypeName(i.nameWithoutPackage)
            ClassNode tn = _classNodesByName?.get(nm)
            if (tn != null && seen.add(nm)) {
                walkTraits(tn, out, seen)          // a trait's own traits install first
                if (isMixin(tn)) out << tn
            }
        }
    }

    /** Every interface/trait name this class satisfies, transitively and up the super-chain. */
    private Set<String> ifaceNamesOf(ClassNode cn) {
        Set<String> out = new LinkedHashSet<String>()
        walkIfaces(cn, out)
        out
    }

    private void walkIfaces(ClassNode c, Set<String> out) {
        if (c == null) return
        for (ClassNode i : c.interfaces) {
            String nm = simpleTypeName(i.nameWithoutPackage)
            if (out.add(nm)) walkIfaces(_classNodesByName?.get(nm), out)
        }
        String sup = simpleTypeName(c.superClass?.nameWithoutPackage)
        if (sup && _classNodesByName?.containsKey(sup)) walkIfaces(_classNodesByName.get(sup), out)
    }

    private Set<String> fieldNamesOf(ClassNode cn) {
        Set<String> names = new LinkedHashSet<String>()
        for (FieldNode fn : cn.fields) if (!fn.synthetic && !fn.name.startsWith('$') && fn.name != 'metaClass') names << fn.name
        for (PropertyNode pn : cn.properties) names << pn.name
        names
    }

    private List<ClassNode> topoSortClasses(List<ClassNode> classes) {
        Map<String, ClassNode> byName = new LinkedHashMap<String, ClassNode>()
        for (ClassNode c : classes) byName.put(simpleClassName(c), c)
        List<ClassNode> done = new ArrayList<ClassNode>()
        Set<String> seen = new HashSet<String>()
        for (ClassNode c : classes) topoVisit(c, byName, seen, done)
        done
    }

    private void topoVisit(ClassNode cn, Map<String, ClassNode> byName, Set<String> seen, List<ClassNode> done) {
        String nm = simpleClassName(cn)
        if (!seen.add(nm)) return
        ClassNode sup = cn.superClass
        String supNm = sup != null ? simpleTypeName(sup.nameWithoutPackage) : null
        if (supNm && byName.containsKey(supNm)) topoVisit(byName.get(supNm), byName, seen, done)
        done << cn
    }

    private void emitUserClasses(List<ClassNode> classes) {
        for (ClassNode c : topoSortClasses(classes)) emitClass(c)
    }

    private void emitClass(ClassNode cn) {
        useModuleOf(cn)
        def name = simpleClassName(cn)
        def parent = parentRef(cn)
        mapLine(cn.lineNumber, cn.columnNumber)
        def kw = 'cla' + 'ss'   // avoid literal `class <ident>` in source (Service preprocessor regex)
        line("${kw} ${name}${parent ? ' extends ' + parent : ''} {".toString())
        def staticOverloads = emitClassBody(cn, name, parent != null, cn.outerClass != null && isInnerOf(cn, simpleClassName(cn.outerClass)))
        line('}')
        def traits = traitsOf(cn)
        _inStatic = true
        // Trait statics belong to each implementing class (Groovy gives every implementor its
        // own copy), and they initialise before the class's own [v4m54].
        (traits.collectMany { staticInits(it) } + staticInits(cn)).each { mi ->
            resetLocals()
            line("${name}.${mi.name} = ${mi.expr != null ? emitExpr((Expression) mi.expr) : zeroOf((ClassNode) mi.type)};".toString())
        }
        // static { } blocks, in source order, after the initialisers they may read.
        if (!cn.isEnum()) staticBlocks(cn).each { resetLocals(); emitStmt(it) }
        _inStatic = false
        staticOverloads.each { String nm, List<String> sigs ->
            line("${name}.${nm} = D\$.ovl([${sigs.join(', ')}]);".toString())
        }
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
        if (isRecord(cn)) line("D\$.record(${name}, [${recordComponents(cn).collect { jsStr(it) }.join(', ')}]);".toString())
        // Enum constants are declared AFTER the class so the class's own methods and statics
        // already exist on it [v4m57].
        if (cn.isEnum()) emitEnumConstants(cn, name)
        _curClassName = null; _curFields = null; _curStaticFields = null; _curMethods = null; _curStaticMethods = null; _curRecord = null
    }

    /** What the class extends in JavaScript: a class of this bundle, a runtime-built exception, or nothing. */
    private String parentRef(ClassNode cn) {
        def sup = cn.superClass
        if (sup == null || sup.name == 'java.lang.Object') return null
        def supNm = simpleTypeName(sup.nameWithoutPackage)
        if (_allClassNames?.contains(supNm) && !(_traitNames?.contains(supNm)) && _classNodesByName?.get(supNm) != null &&
            !((ClassNode) _classNodesByName.get(supNm)).isInterface()) return supNm
        isExceptionName(supNm) ? 'D$.exc(' + jsStr(supNm) + ')' : null
    }

    /** The statements of the class's static { } blocks. */
    private List<Statement> staticBlocks(ClassNode cn) {
        def clinit = cn.methods.find { it.name == '<clinit>' }
        def code = clinit?.code
        code instanceof BlockStatement ? ((BlockStatement) code).statements.findAll { it instanceof BlockStatement } : []
    }

    /**
     * Enum constants. The parser has already folded each one into the static initialiser as
     * {@code NAME = $INIT("NAME", ordinal, args...)}, called on the constant's own body class
     * when it has one; the constructor arguments and the body are read back from there.
     */
    private void emitEnumConstants(ClassNode cn, String name) {
        def consts = enumConstants(cn)
        if (!consts) return
        Map<String, List<Expression>> args = [:]
        Map<String, ClassNode> bodies = [:]
        def clinit = cn.methods.find { it.name == '<clinit>' }
        def code = clinit?.code
        if (code instanceof BlockStatement) {
            ((BlockStatement) code).statements.each { Statement st ->
                if (!(st instanceof ExpressionStatement)) return
                def be = ((ExpressionStatement) st).expression
                if (!(be instanceof BinaryExpression)) return
                Expression bl = ((BinaryExpression) be).leftExpression, br = ((BinaryExpression) be).rightExpression
                if (!(bl instanceof FieldExpression) || !(br instanceof StaticMethodCallExpression)) return
                def call = (StaticMethodCallExpression) br
                if (call.method != '$INIT' || !(call.arguments instanceof TupleExpression)) return
                def fname = ((FieldExpression) bl).fieldName
                def xs = ((TupleExpression) call.arguments).expressions
                if (xs.size() > 2) args[fname] = xs.subList(2, xs.size())
                def body = _hiddenClasses?.get(call.ownerType.nameWithoutPackage)
                if (body != null) bodies[fname] = (ClassNode) body
            }
        }
        def js = new StringBuilder("D\$.enumOf(${name}, [${consts.collect { String it -> jsStr(it) }.join(', ')}]")
        if (args || bodies) {
            _inStatic = true
            resetLocals()
            js << ', [' << consts.collect { args.containsKey(it) ? '[' + emitList(args[it]) + ']' : 'null' }.join(', ') << ']'
            _inStatic = false
        }
        if (bodies) {
            js << ', {' << bodies.collect { String k, ClassNode b -> k + ': ' + classExpr(b, name + '$' + k, name, []) }.join(', ') << '}'
        }
        line(js.toString() + ');')
        staticBlocks(cn).each { _inStatic = true; resetLocals(); emitStmt(it); _inStatic = false }
    }

    /** A class as an expression: an anonymous class, or the body of one enum constant. */
    private String classExpr(ClassNode cn, String name, String parent, List<String> ifaces) {
        def saved = [_curClassName, _curFields, _curStaticFields, _curMethods, _curStaticMethods, _curLocals, _inClosure, _inStatic, _inAsync, _curRecord, _lineOffset, _clDepth, _clUsed]
        def buf = swapBuffer()
        String body
        try {
            _inClosure = 0; _inAsync = 0; _inStatic = false; _clDepth = 0; _clUsed = []
            useModuleOf(cn)
            _indentN++
            emitClassBody(cn, name, parent != null, true)
            _indentN--
        } finally {
            body = restoreBuffer(buf)
            _curClassName = (String) saved[0]; _curFields = (Set) saved[1]; _curStaticFields = (Set) saved[2]; _curMethods = (Set) saved[3]
            _curStaticMethods = (Set) saved[4]; _curLocals = (Set) saved[5]; _inClosure = (int) saved[6]; _inStatic = (boolean) saved[7]
            _inAsync = (int) saved[8]; _curRecord = (ClassNode) saved[9]; _lineOffset = (int) saved[10]; _clDepth = (int) saved[11]; _clUsed = (List<Boolean>) saved[12]
        }
        def cls = 'class ' + name + (parent != null ? ' extends ' + typeRef(parent) : '') + ' {\n' + body + indentStr() + '}'
        ifaces ? 'D$.iface(' + cls + ', [' + ifaces.collect { jsStr(it) }.join(', ') + '])' : cls
    }

    /**
     * Everything between a class's braces, leaving the per-class state set for what follows
     * the class. Returns the static methods that are overloaded, as name -> D$.ovl entries.
     */
    private Map<String, List<String>> emitClassBody(ClassNode cn, String name, boolean hasSuper, boolean inner) {
        _curClassName = name
        _curRecord = isRecord(cn) ? cn : null
        _curFields = collectAllFields(cn)
        // Trait members are installed FIRST so the class's own overwrite them [v4m53].
        def traits = traitsOf(cn)
        _curStaticFields = staticFieldNames(cn)
        for (ClassNode tn : traits) _curStaticFields.addAll(staticFieldNames(tn))
        _curMethods = collectAllMethods(cn)
        _curStaticMethods = collectAllStaticMethods(cn)
        scanTraitSuper(cn, traits)
        // gs architecture: instance methods become per-instance closures (fields lexical via
        // _self, `this` dynamic -- Vue hooks receive the proxy); statics + @GsNative stay on
        // the class (native bodies use raw `this` and get bindAll'd).
        def realMs = cn.methods.findAll { !it.synthetic && !it.name.startsWith('$') && it.name != '<clinit>' && it.name != '<init>' }
        def ownNames = realMs.collect { it.name } as Set
        def traitMs = traits.collectMany { tn ->
            tn.methods.findAll { !it.synthetic && !it.static && !isGsNative(it) && it.code != null }
        }
        def traitProtoMs = traits.collectMany { tn ->
            tn.methods.findAll { !it.synthetic && (it.static || isGsNative(it)) && !ownNames.contains(it.name) && (it.code != null || isGsNative(it)) }
        }
        // An abstract method has no body to install, and installing an empty one would hide a
        // trait's or a parent's implementation.
        def instanceMs = traitMs + realMs.findAll { !it.static && !isGsNative(it) && !(it.abstract && it.code == null) }
        def protoMs = traitProtoMs + realMs.findAll { it.static || isGsNative(it) }
        Map<String, List<String>> staticOverloads = [:]
        _indentN++
        emitConstructor(cn, name, hasSuper, instanceMs, inner)
        protoMs.groupBy { it.name }.each { String nm, List<MethodNode> g ->
            def statics = g.findAll { it.static && !isGsNative(it) }
            if (statics.size() < 2) { g.each { emitInstanceMethod(cn, it) }; return }
            (g - statics).each { emitInstanceMethod(cn, it) }
            List<String> sigs = new ArrayList<String>()
            statics.eachWithIndex { MethodNode m, int i ->
                emitInstanceMethod(cn, m, nm + '$' + i)
                sigs << sigJs(m.parameters, name + '.' + nm + '$' + i)
            }
            staticOverloads[nm] = sigs
        }
        _indentN--
        staticOverloads
    }

    /** Records which trait methods this class calls as {@code Trait.super.m()}, so they are kept by name. */
    private void scanTraitSuper(ClassNode cn, List<ClassNode> traits) {
        _traitSuperRefs = [:]
        if (!traits) return
        def names = traits.collect { simpleClassName((ClassNode) it) } as Set
        def refs = _traitSuperRefs
        def v = new org.codehaus.groovy.ast.CodeVisitorSupport() {
            void visitMethodCallExpression(MethodCallExpression e) {
                def o = e.objectExpression
                if (o instanceof PropertyExpression && ((PropertyExpression) o).propertyAsString == 'super' &&
                    ((PropertyExpression) o).objectExpression instanceof VariableExpression) {
                    def tn = ((VariableExpression) ((PropertyExpression) o).objectExpression).name
                    if (names.contains(tn) && e.methodAsString != null) refs.computeIfAbsent(tn) { new HashSet<String>() }.add(e.methodAsString)
                }
                super.visitMethodCallExpression(e)
            }
        }
        cn.methods.each { it.code?.visit(v) }
    }

    /** What a field of this type holds before anything is assigned to it. */
    private static String zeroOf(ClassNode t) {
        def n = t?.name
        if (n == 'boolean') return 'false'
        (n == 'int' || n == 'long' || n == 'short' || n == 'byte' || n == 'double' || n == 'float') ? '0' : 'null'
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
        if (cn.isEnum()) { names << 'values'; names << 'valueOf' }   // the parser marks these synthetic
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
    private List<String> enumConstants(ClassNode cn) {
        List<String> names = new ArrayList<String>()
        for (FieldNode fn : cn.fields) if (fn.static && (fn.modifiers & 0x4000) != 0) names << fn.name
        names
    }

    private Set<String> staticFieldNames(ClassNode cn) {
        Set<String> s = new LinkedHashSet<String>()
        for (FieldNode fn : cn.fields) if (fn.static && !fn.synthetic) s << fn.name
        for (PropertyNode pn : cn.properties) if (pn.static) s << pn.name
        s
    }

    /**
     * Instance fields and properties as [name, expr, type] (properties win). {@code expr} is
     * null for a field declared without a value, which still has to exist on the object.
     */
    private List<Map> instanceInits(ClassNode cn) {
        List<Map> result = new ArrayList<Map>()
        Set<String> seen = new HashSet<String>()
        for (PropertyNode p : cn.properties) if (!p.static) { seen << p.name; result << [name: p.name, expr: p.initialExpression, type: p.type] }
        for (FieldNode f : cn.fields) {
            if (!f.static && !f.synthetic && f.name != 'metaClass' && !f.name.startsWith('$') && seen.add(f.name))
                result << [name: f.name, expr: f.initialValueExpression, type: f.type]
        }
        result
    }

    /** Static fields and properties as [name, expr, type]; an enum's own constants are not among them. */
    private List<Map> staticInits(ClassNode cn) {
        List<Map> result = new ArrayList<Map>()
        Set<String> seen = new HashSet<String>()
        for (PropertyNode p : cn.properties) if (p.static) { seen << p.name; result << [name: p.name, expr: p.initialExpression, type: p.type] }
        for (FieldNode f : cn.fields) {
            if (f.static && !f.synthetic && f.name != 'metaClass' && !seen.contains(f.name) &&
                !(cn.isEnum() && f.initialValueExpression == null)) { seen << f.name; result << [name: f.name, expr: f.initialValueExpression, type: f.type] }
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
     *                        this class's field initialisers and initialiser blocks, then the
     *                        constructor body. Several constructors share it: the first whose
     *                        argument count and declared types fit is the one that runs.
     * Both helpers are prototype methods; D$.bindAll/metaClass skip the `$gs` prefix.
     */
    private void emitConstructor(ClassNode cn, String name, boolean hasSuper, List<MethodNode> instanceMs, boolean inner) {
        def ctors = cn.declaredConstructors.findAll { !it.synthetic }
        // Trait property initialisers run before the class's own, same precedence as methods.
        List<Map> inits = traitsOf(cn).collectMany { instanceInits((ClassNode) it) } + instanceInits(cn)
        def record = isRecord(cn)
        line('constructor(...a) {')
        _indentN++
        if (hasSuper) line('super();')
        line("if (new.target === ${name}) { ${inner ? 'this.$outer = D$.takeOuter(); ' : ''}D\$.bindAll(this); this.\$gsBind(); this.\$gsInit(...a); }".toString())
        _indentN--
        line('}')
        line('$gsBind() {')
        _indentN++
        if (hasSuper) line('super.$gsBind();')
        line('const _self = this;')
        emitSuperCapture(cn, instanceMs)
        emitMethodClosures(instanceMs)
        _indentN--
        line('}')
        Closure emitInits = {
            inits.each { Map mi ->
                resetLocals()
                // A field with no initialiser keeps whatever a parent constructor gave it.
                if (mi.expr != null) line("this.${mi.name} = ${emitExpr((Expression) mi.expr)};".toString())
                else if (!record) line("if (this.${mi.name} === undefined) this.${mi.name} = ${zeroOf((ClassNode) mi.type)};".toString())
            }
            cn.objectInitializerStatements.each { Statement st -> resetLocals(); emitStmt(st) }
        }
        if (record && !ctors) {
            // The canonical constructor: the compact constructor's checks, then the components.
            def comps = recordComponents(cn)
            line("\$gsInit(${comps.join(', ')}) {".toString())
            _indentN++
            line('const _self = this;')
            if (hasSuper) line('super.$gsInit();')
            def pre = cn.annotations.find { it.classNode?.nameWithoutPackage == 'TupleConstructor' }?.getMember('pre')
            if (pre instanceof ClosureExpression) {
                def savedLocals = _curLocals
                _curLocals = new HashSet(comps)
                emitBody(((ClosureExpression) pre).code, false)
                _curLocals = savedLocals
            }
            comps.each { line("this.${it} = ${it} === undefined ? null : ${it};".toString()) }
            emitInits()
            _indentN--
            line('}')
        } else if (ctors.size() <= 1) {
            def c = ctors ? ctors[0] : null
            def params = c ? paramList(c.parameters) : ''
            line("\$gsInit(${params}) {".toString())
            _indentN++
            line('const _self = this;')
            emitCtorBody(c, name, hasSuper, emitInits)
            _indentN--
            line('}')
        } else {
            line('$gsInit(...a) {')
            _indentN++
            line('const _self = this;')
            // Typed parameters first: the more a constructor says about its arguments, the earlier it is tried.
            List<ConstructorNode> ordered = ctors.sort(false) { ConstructorNode c -> -typedCount(c.parameters) }
            ordered.eachWithIndex { ConstructorNode c, int i ->
                Parameter[] ps = c.parameters
                int max = ps.length
                int min = ps.count { it.initialExpression == null } as int
                boolean varargs = max > 0 && ps[max - 1].type?.isArray()
                if (varargs && min > 0) min--
                def cond = [varargs ? "a.length >= ${min}".toString() : (min == max ? "a.length === ${max}".toString() : "a.length >= ${min} && a.length <= ${max}".toString())]
                ps.eachWithIndex { Parameter p, int j -> def t = (varargs && j == max - 1) ? null : argTest(p, "a[${j}]".toString()); if (t) cond << t }
                line((i > 0 ? '} else ' : '') + "if (${cond.join(' && ')}) {".toString())
                _indentN++
                ps.eachWithIndex { Parameter p, int j ->
                    if (varargs && j == max - 1) line("let ${p.name} = a.slice(${j});".toString())
                    else if (p.initialExpression != null) line("let ${p.name} = a[${j}] === undefined ? ${emitExpr(p.initialExpression)} : a[${j}];".toString())
                    else line("let ${p.name} = a[${j}];".toString())
                }
                emitCtorBody(c, name, hasSuper, emitInits)
                _indentN--
            }
            line('}')
            _indentN--
            line('}')
        }
    }

    /**
     * super(..)/this(..) chaining, field initialisers, then the body. Groovy runs the parent
     * constructor first (implicitly super() when the body has no explicit call); this(..)
     * delegates wholesale, so the field initialisers are NOT run a second time. this(..) names
     * the class, because `this.$gsInit` on a subclass instance is the subclass's.
     */
    private int typedCount(Parameter[] ps) {
        int n = 0
        for (Parameter p : ps) if (typeToken(p.type) != 'null') n++
        n
    }

    private void emitCtorBody(ConstructorNode c, String name, boolean hasSuper, Closure emitInits) {
        def savedLocals = _curLocals
        Set<String> paramNames = new HashSet<String>()
        if (c?.parameters) for (Parameter p : c.parameters) paramNames << p.name
        _curLocals = paramNames
        def code = c?.code
        List<Statement> stmts = (code instanceof BlockStatement) ? ((BlockStatement) code).statements : (code ? [code] : [])
        def first = stmts ? stmts[0] : null
        ConstructorCallExpression chain = null
        if (first instanceof ExpressionStatement && ((ExpressionStatement) first).expression instanceof ConstructorCallExpression) {
            def cc = (ConstructorCallExpression) ((ExpressionStatement) first).expression
            if (cc.superCall || cc.thisCall) chain = cc
        }
        if (chain?.thisCall) {
            def a = emitArgs(chain.arguments)
            line("${name}.prototype.\$gsInit.call(this${a ? ', ' + a : ''});".toString())
        } else {
            if (hasSuper) line("super.\$gsInit(${chain ? emitArgs(chain.arguments) : ''});".toString())
            emitInits()
        }
        _curLocals = new HashSet(paramNames)
        stmts.eachWithIndex { Statement st, int i ->
            if (i == 0 && chain != null) return
            trackLocals(st)
            emitStmt(st)
        }
        _curLocals = savedLocals
    }

    private void emitInstanceMethod(ClassNode cn, MethodNode m, String jsName = null) {
        def savedAsync = _inAsync
        _inAsync = (!isGsNative(m) && hasAwait(m.code)) ? 1 : 0
        def prefix = (m.static ? 'static ' : '') + (_inAsync ? 'async ' : '')
        def params = paramList(m.parameters)
        mapLine(m.lineNumber, m.columnNumber)
        line("${prefix}${methodName(jsName ?: m.name)}(${params}) {".toString())
        if (isGsNative(m)) {
            emitGsNativeBody(m)
        } else {
            def savedStatic = _inStatic
            _inStatic = m.static
            _indentN++
            line('const _self = this;')
            emitBodyStmts(m, m.parameters, !isVoidReturn(m))
            _indentN--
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
    private void emitSuperCapture(ClassNode cn, List<MethodNode> instanceMs) {
        def parentNames = [] as Set
        def supName = simpleTypeName(cn.superClass?.nameWithoutPackage)
        int guard = 0
        while (supName && _classNodesByName?.containsKey(supName) && guard++ < 30) {
            def sn = (ClassNode) _classNodesByName[supName]
            parentNames.addAll(sn.methods.findAll { !it.synthetic }.collect { it.name })
            traitsOf(sn).each { parentNames.addAll(((ClassNode) it).methods.findAll { !it.synthetic }.collect { it.name }) }
            supName = simpleTypeName(sn.superClass?.nameWithoutPackage)
        }
        def captured = instanceMs*.name.findAll { parentNames.contains(it) && (it ==~ /[A-Za-z_\$][A-Za-z0-9_\$]*/) }
        if (captured) {
            line("const _super\$ = { ${captured.unique().collect { "${it}: this.${it}" }.join(', ')} };".toString())
        } else {
            line('const _super$ = {};')
        }
    }

    /**
     * The per-instance method closures. A later method with the same name and parameter
     * types replaces an earlier one (a class beats its traits); the same name with different
     * parameters is an overload, and a dispatcher chooses between them at the call.
     */
    private void emitMethodClosures(List<MethodNode> instanceMs) {
        Map<String, List<MethodNode>> groups = [:]
        List<MethodNode> shadowed = []
        instanceMs.each { MethodNode m ->
            def g = groups.computeIfAbsent(m.name) { [] }
            def same = g.find { MethodNode o -> o.parameters.length == m.parameters.length &&
                (0..<m.parameters.length).every { int i -> o.parameters[i].type?.name == m.parameters[i].type?.name } }
            if (same != null) { g.remove(same); shadowed << same }
            g << m
        }
        // A trait method some class calls as Trait.super.m() stays reachable under its own name,
        // even where a later trait or the class itself has replaced it.
        Closure<String> keptAs = { MethodNode m ->
            def tn = simpleClassName(m.declaringClass)
            _traitSuperRefs.get(tn)?.contains(m.name) ? '_ts$' + tn + '$' + m.name : null
        }
        shadowed.each { MethodNode m -> def k = keptAs(m); if (k) emitMethodClosure(m, k) }
        groups.each { String nm, List<MethodNode> g ->
            def lhs = (nm ==~ /[A-Za-z_\$][A-Za-z0-9_\$]*/) ? '_self.' + nm : '_self[' + jsStr(nm) + ']'
            if (g.size() == 1) {
                def k = keptAs(g[0])
                if (k) { emitMethodClosure(g[0], k); line(lhs + ' = ' + k + ';') }
                else emitMethodClosure(g[0], null)
                return
            }
            def sigs = []
            g.each { MethodNode m ->
                def id = keptAs(m) ?: '_ov' + (_ovN++)
                emitMethodClosure(m, id)
                sigs << sigJs(m.parameters, id)
            }
            line("${lhs} = D\$.ovl([${sigs.join(', ')}], _super\$[${jsStr(nm)}]);".toString())
        }
    }

    /**
     * Instance method as a per-instance closure: fields via _self, `this` dynamic (gs parity).
     * {@code constName} holds it in a local instead of on the instance, for a dispatcher to call.
     */
    private void emitMethodClosure(MethodNode m, String constName = null) {
        def params = paramList(m.parameters)
        mapLine(m.lineNumber, m.columnNumber)
        def lhs = constName ? 'const ' + constName :
                  ((m.name ==~ /[A-Za-z_\$][A-Za-z0-9_\$]*/) ? "_self.${m.name}".toString() : "_self[${jsStr(m.name)}]".toString())
        def savedAsync = _inAsync
        _inAsync = hasAwait(m.code) ? 1 : 0
        line("${lhs} = ${_inAsync ? 'async ' : ''}function(${params}) {".toString())
        _inClosure++
        _indentN++
        line('const _this$ = (this === undefined || this === globalThis) ? _self : this;')
        emitBodyStmts(m, m.parameters, !isVoidReturn(m))
        _indentN--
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
        _curLocals = new HashSet(params*.name)
        emitBody(m.code, implicitReturn)
        _curLocals = savedLocals
    }

    private void trackLocals(Statement st) {
        if (st instanceof ExpressionStatement && st.expression instanceof DeclarationExpression) {
            Expression le = ((DeclarationExpression) ((ExpressionStatement) st).expression).leftExpression
            if (le instanceof VariableExpression) _curLocals << ((VariableExpression) le).name
            else if (le instanceof TupleExpression) {
                for (Expression x : ((TupleExpression) le).expressions) if (x instanceof VariableExpression) _curLocals << ((VariableExpression) x).name
            }
        }
    }

    private void resetLocals() { _curLocals = new HashSet<String>() }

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

    private static final Set BOOLEAN_OPS = ['==','!=','===','!==','<','>','<=','>=','&&','||','==>','in','!in','instanceof','!instanceof','==~'] as Set

    // op -> the D$ helper that carries its Groovy meaning; null keeps the JavaScript operator.
    private static final Map<String, String> COMPOUND_OPS = ['+=': 'plus', '-=': 'minus', '*=': 'multiply', '/=': 'div', '%=': 'mod',
        '**=': 'power', '<<=': 'leftShift', '>>=': 'rightShift', '>>>=': (String) null, '&=': 'band', '|=': 'bor', '^=': 'bxor']

    /** An expression in a boolean position: Groovy truth, unless the operator already yields a boolean. */
    private String boolExpr(Expression e) {
        if (e instanceof BooleanExpression && !(e instanceof NotExpression)) return boolExpr(((BooleanExpression) e).expression)
        if (e instanceof NotExpression) return emitExpr(e)
        if (e instanceof BinaryExpression && BOOLEAN_OPS.contains(((BinaryExpression) e).operation.text)) return emitBinary((BinaryExpression) e)
        if (e instanceof ConstantExpression && ((ConstantExpression) e).value instanceof Boolean) return emitExpr(e)
        return 'D$.truthy(' + emitExpr(e) + ')'
    }

    // =====================================================================
    // Source map (v3)
    // =====================================================================

    private String buildSourceMap(String src) {
        try {
            return SourceMapV3.generate(_mappings, 'script.groovy', src, 'script.js')
        } catch (Throwable t) {
            return null
        }
    }

    private static final char MARK = (char) 0xE000, MARK_END = (char) 0xE001

    /**
     * Notes that the text written next comes from this source position, by writing a numbered
     * mark into the text itself. Where that text ends up is not known here: a closure or class
     * body is built in a side buffer and placed later, inside an expression of any length. The
     * mark travels with it, and {@link #resolveMarks} reads its place off the finished output.
     */
    private void mapLine(int srcLine, int srcCol) {
        if (srcLine <= 0) return
        _sb.append(MARK).append(_marks.size()).append(MARK_END)
        _marks.add([srcLine + _lineOffset - 1, Math.max(0, (srcCol == 0 ? 1 : srcCol) - 1)] as int[])
    }

    /** The finished JavaScript without its marks, each one recorded as [genLine, genCol, srcLine, srcCol]. */
    private String resolveMarks() {
        int n = _sb.length()
        def out = new StringBuilder(n)
        int line = 0, lineStart = 0, removed = 0, from = 0   // lineStart counts in the output, marks taken out
        for (int i = 0; i < n; i++) {
            char c = _sb.charAt(i)
            if (c == (char) '\n') { line++; lineStart = i + 1 - removed; continue }
            if (c != MARK) continue
            int j = i + 1, id = 0
            while (j < n && j - i < 11 && Character.isDigit(_sb.charAt(j))) { id = id * 10 + (((int) _sb.charAt(j)) - 48); j++ }
            if (j == i + 1 || j >= n || _sb.charAt(j) != MARK_END || id >= _marks.size()) continue   // not one of ours
            int[] src = _marks.get(id)
            int col = i - removed - lineStart
            int[] last = _mappings.isEmpty() ? null : _mappings.get(_mappings.size() - 1)
            // A block and its first statement start at the same place; the statement is the closer answer.
            if (last != null && last[0] == line && last[1] == col) _mappings.remove(_mappings.size() - 1)
            _mappings.add([line, col, src[0], src[1]] as int[])
            out.append(_sb, from, i)
            from = j + 1
            removed += from - i
            i = j
        }
        out.append(_sb, from, n).toString()
    }

    // =====================================================================
    // Low-level emit helpers
    // =====================================================================

    private void w(String s) { _sb.append(s) }
    private void wn() { _sb.append('\n') }
    private void line(String s) {
        if (!_pendingVars.isEmpty()) {
            def decl = 'var ' + _pendingVars.join(', ') + ';'
            _pendingVars = []
            w(indentStr()); w(decl); wn()
        }
        w(indentStr()); w(s); wn()
    }
    private void rawLine(String s) { _sb.append(s); _sb.append('\n') }  // verbatim, no indent (for @GsNative JS)
    private static final String[] INDENTS = (0..40).collect { '  ' * it } as String[]
    private String indentStr() { _indentN < INDENTS.length ? INDENTS[_indentN] : '  ' * _indentN }
    // buffer swap for nested emission (closures)
    private StringBuilder swapBuffer() {
        def saved = _sb
        _sb = new StringBuilder()
        return saved
    }
    private String restoreBuffer(StringBuilder saved) {
        def inner = _sb.toString()
        _sb = saved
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
