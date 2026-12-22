package io.github.i3soft.grooves

/**
 * Runs emitted JavaScript, and runs the same source through real Groovy, so a spec can compare
 * the two.
 *
 * <b>Why this exists.</b> {@link GroovyJsEmitterParitySpec} hashes the emitter's output against
 * recorded values. That proves the output has not drifted; it cannot prove it is CORRECT,
 * because nothing ever executes the result. A wrong-but-stable emitter passes every hash. These
 * specs run the JavaScript.
 *
 * <b>The engine.</b> quickjs4j is QuickJS compiled to WASM and executed by Chicory -- pure Java,
 * so the build agent needs no native library and no Node.
 *
 * <b>The stubs.</b> Emitted bundles reach for browser globals at load time; the stub block below
 * supplies them.
 *
 * <b>The IIFE.</b> User code runs as {@code (function(){...}).call(globalThis)}. A bundle that
 * carries a runtime does {@code root = this; root.gs = gs}, and quickjs4j's module scope leaves a
 * plain call's {@code this} undefined -- so without the explicit receiver the runtime installs
 * itself onto nothing and every later reference fails.
 */
class JsSandbox {

    /** Browser globals an emitted bundle touches on the way up, plus the stdout collector. */
    private static final String STUBS = '''
var window={location:{hostname:"test",protocol:"https:",href:""},addEventListener:function(){},navigator:{onLine:true}};
var self=window;
var document={readyState:"complete",getElementById:function(){return null},createElement:function(){return{src:""}},getElementsByTagName:function(){return[[]]},addEventListener:function(){}};
var navigator={onLine:true,userAgent:"GroovES",connection:{}};
var localStorage={_d:{},getItem:function(k){return this._d[k]||null},setItem:function(k,v){this._d[k]=v}};
var setTimeout=function(fn){fn();return 0};
var setInterval=function(){return 0};
var clearInterval=function(){};
var fetch=function(){return Promise.resolve({ok:true,text:function(){return Promise.resolve("")}})};
var Image=function(){};
var Cookies={get:function(){return null},set:function(){}};
var __stdout=[];
var __realLog=console.log.bind(console);
console.log=function(){__stdout.push(Array.prototype.slice.call(arguments).join(" "))};
console.info=function(){__stdout.push(Array.prototype.slice.call(arguments).join(" "))};
console.error=function(){__stdout.push("ERROR: "+Array.prototype.slice.call(arguments).join(" "))};
console.warn=function(){__stdout.push("WARN: "+Array.prototype.slice.call(arguments).join(" "))};
'''

    /**
     * Prints the collected stdout as JSON on the last line, which is what {@link #runJs} parses.
     * The turns before it let what the source awaits finish and print first.
     */
    private static final String EPILOGUE = '\n(async function(){ for (var i = 0; i < 60; i++) await null; __realLog(JSON.stringify({stdout:__stdout})); })();'

    private static Class<?> runnerClass() {
        Thread.currentThread().contextClassLoader.loadClass('io.roastedroot.quickjs4j.core.Runner')
    }

    private static final Map<String, byte[]> COMPILED = new java.util.concurrent.ConcurrentHashMap<>()

    /**
     * An output's runtime, the part before the program mark, compiled once per distinct text: it is
     * most of every output and the same in nearly all of them. The program then runs in the same
     * engine, with what the runtime declares as globals, as they are on a page.
     */
    private static byte[] compiledRuntime(String runtime) {
        COMPILED.computeIfAbsent(runtime) {
            def names = (STUBS + runtime).findAll(/(?m)^var ([\w$]+)/) { all, n -> n }.unique()
            def runner = runnerClass().builder().build()
            try { runner.compile(STUBS + runtime + '\nglobalThis._self = undefined;' +
                names.collect { "if (typeof ${it} !== 'undefined') globalThis.${it} = ${it};" }.join('')) }
            finally { runner.close() }
        }
    }

    /**
     * Execute JavaScript and collect what it printed.
     *
     * Returns [success, stdout, error]. A thrown JavaScript error is a failed RESULT, never an
     * exception out of here: a spec asserting on 400 cases wants the failing case's message in
     * its report, not a stack trace that ends the run.
     */
    static Map runJs(String js, String harness = null) {
        def runner = null
        try {
            runner = runnerClass().builder().build()
            int at = js.indexOf(GroovyJsEmitter.PROGRAM_MARK)
            if (at >= 0) runner.exec(compiledRuntime(js.substring(0, at)))
            runner.compileAndExec((at >= 0 ? '' : STUBS) + (harness ? harness + '\n' : '') + '(function(){\n' + (at >= 0 ? js.substring(at) : js) + '\n}).call(globalThis);' + EPILOGUE)
            def raw = runner.stdout()?.trim()
            def lines = raw ? raw.split('\n') as List : []
            def parsed = new groovy.json.JsonSlurper().parseText(lines ? lines[-1] : '{}')
            [success: true, stdout: (parsed?.stdout ?: []).join('\n'), error: null]
        } catch (Throwable t) {
            [success: false, stdout: '', error: t.message ?: t.toString()]
        } finally {
            try { runner?.close() } catch (ignored) { }
        }
    }

    /**
     * Transpile, then run. Returns [phase, success, stdout, error, js].
     *
     * {@code harness} is JavaScript prepended to the emitted bundle, for the handful of cases that
     * need a global the emitter cannot produce -- a foreign, non-plain object standing in for a
     * grooscript map, say. It goes before the bundle rather than inside it so the bundle sees it
     * exactly as it would see a global from another script on the page.
     */
    static Map transpileAndRun(String groovySource, String harness = null, String version = 'test') {
        def t = new GroovyJsEmitter(version).transpile(groovySource)
        if (!t.success) return [phase: 'transpile', success: false, stdout: '', error: (t.errors ?: []).join(' | '), js: null]
        def r = runJs(t.js, harness)
        [phase: r.success ? 'ok' : 'execute', success: r.success, stdout: r.stdout, error: r.error, js: t.js]
    }

    /**
     * What REAL Groovy prints for this source -- the oracle.
     *
     * Groovy itself is on this classpath, so the expectation is COMPUTED, and a case can
     * never drift from the language it is supposed to be testing.
     *
     * Returns [success, stdout, error]; a source real Groovy itself rejects is a failed result, so
     * the caller can skip it rather than report it as an emitter fault.
     *
     * Output is captured by binding {@code out}, which {@code Script.println} resolves before it
     * falls back to {@code System.out}. Reassigning {@code System.out} would work too and is what
     * this first did, but it is process-global: any other test printing concurrently lands in this
     * case's buffer, and a throw between the swap and the restore leaves the JVM's stdout pointing
     * at a dead stream for every test that follows.
     */
    static Map runGroovy(String source) {
        def captured = new StringWriter()
        def binding = new Binding()
        binding.setVariable('out', new PrintWriter(captured))
        try {
            new GroovyShell(binding).evaluate(source)
            [success: true, stdout: captured.toString().trim(), error: null]
        } catch (Throwable t) {
            [success: false, stdout: '', error: t.message ?: t.toString()]
        }
    }

    /** The lines a case asserts on. Everything the bundle logs on its own way up is noise. */
    static List outLines(String stdout) {
        (stdout ?: '').readLines().findAll { it.startsWith('OUT:') }
    }
}
