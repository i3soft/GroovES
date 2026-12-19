package io.github.i3soft.grooves

/**
 * Runs emitted JavaScript, and runs the same source through real Groovy, so a spec can compare
 * the two.
 *
 * <b>Why this exists.</b> {@link GroovyJsEmitterParitySpec} hashes the emitter's output against
 * recorded values. That proves the platform copy has not drifted from the product emitter it was
 * taken from; it cannot prove either one is CORRECT, because nothing ever executes the result. A
 * wrong-but-stable emitter passes every hash. These specs run the JavaScript.
 *
 * <b>The engine.</b> quickjs4j is QuickJS compiled to WASM and executed by Chicory -- pure Java,
 * so the build agent needs no native library and no Node. It is the same engine the product's
 * {@code jsRunnerService} uses, which is what makes a product result and a platform result
 * comparable.
 *
 * <b>The stubs.</b> Emitted bundles reach for browser globals at load time. The stub block below
 * is the product harness's, kept deliberately close to it: a difference here would show up as a
 * behavioural difference between the two suites that is really a harness difference.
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
var navigator={onLine:true,userAgent:"DymicoScript",connection:{}};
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

    /** Prints the collected stdout as JSON on the last line, which is what {@link #runJs} parses. */
    private static final String EPILOGUE = '\n__realLog(JSON.stringify({stdout:__stdout}));'

    private static Class<?> runnerClass() {
        Thread.currentThread().contextClassLoader.loadClass('io.roastedroot.quickjs4j.core.Runner')
    }

    /**
     * Execute JavaScript and collect what it printed.
     *
     * Returns [success, stdout, error]. A thrown JavaScript error is a failed RESULT, never an
     * exception out of here: a spec asserting on 400 cases wants the failing case's message in
     * its report, not a stack trace that ends the run.
     */
    static Map runJs(String js) {
        def runner = null
        try {
            runner = runnerClass().builder().build()
            runner.compileAndExec(STUBS + '(function(){\n' + js + '\n}).call(globalThis);' + EPILOGUE)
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
     * Transpile with the platform emitter, then run. Returns [phase, success, stdout, error, js].
     *
     * {@code harness} is JavaScript prepended to the emitted bundle, for the handful of cases that
     * need a global the emitter cannot produce -- a foreign, non-plain object standing in for a
     * grooscript map, say. It goes before the bundle rather than inside it so the bundle sees it
     * exactly as it would see a global from another script on the page.
     */
    static Map transpileAndRun(String groovySource, String harness = null, String version = 'test') {
        def t = new GroovyJsEmitter(version).transpile(groovySource)
        if (!t.success) return [phase: 'transpile', success: false, stdout: '', error: (t.errors ?: []).join(' | '), js: null]
        def r = runJs(harness ? (harness + '\n' + t.js) : t.js)
        [phase: r.success ? 'ok' : 'execute', success: r.success, stdout: r.stdout, error: r.error, js: t.js]
    }

    /**
     * What REAL Groovy prints for this source -- the oracle.
     *
     * This is the whole reason these cases are worth more in the platform than in the product: in
     * Dymico each expectation is a pinned string, regenerated by hand when the emitter changes. On
     * this classpath Groovy itself is present, so the expectation is COMPUTED, and a case can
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
