package io.github.i3soft.grooves

import groovy.json.JsonSlurper
import spock.lang.Shared
import spock.lang.Specification
import spock.lang.Unroll

/**
 * The GrooScript project's own test suite, run against this emitter: 84 cases that assert on
 * themselves and must therefore transpile AND execute without a failed assertion.
 *
 * <b>Why these and not more of the same.</b> Every other suite here was written alongside the
 * emitter, so it covers what the emitter was built to do. This one was written against a different
 * transpiler years earlier, and it is the only thing in the platform that exercises traits, enums,
 * operator overloading, varargs, inner classes and categories at all. When it was first run against
 * the product emitter it found two cases that emitted INVALID JavaScript -- {@code -(-5)} became
 * {@code (--5)}, and {@code this.metaClass = mc} became an assignment to a call -- and a single
 * SyntaxError takes down the whole bundle, not just the statement that caused it.
 *
 * <b>The sources are unmangled.</b> In Dymico these live in Service files, and the Service
 * preprocessor rewrites a literal {@code class X} inside a string, injecting broker boilerplate
 * ({@code WeakReference _oRef}, {@code ConfigWrapperService.wrapWithTransactionWrap}) and redirecting
 * {@code println} to the logger. Transpiling that measures the preprocessor, not the emitter --
 * it showed up as {@code 'WeakReference' is not defined} on 40-odd cases. The block was stripped
 * when these were copied here, and there is no preprocessor on this side to put it back.
 *
 * 60 of the 84 pass, which is what the product records for this emitter, and ahead of the
 * GrooScript library's own 55. The remaining 24 are listed in {@link #KNOWN_GAPS} with what each
 * one needs.
 */
class GroovyJsUpstreamCorpusSpec extends Specification {

    /**
     * Cases this emitter does not handle, and why. Keyed "suite/name".
     *
     * They are asserted to STILL fail. Making one pass is a genuine capability gain that has to
     * delete its entry here, which is the only way the count in this file's header stays true.
     */
    static final Map<String, String> KNOWN_GAPS = [
        'gsTest_Misc/asts/advancedNative'   : '@GsNative method calling back into a normal method on the same instance',
        'gsTest_Misc/asts/native'           : '@GsNative bodies inferring a return value from the method name',
        'gsTest_Misc/asts/simpleNative'     : '@GsNative getter among ordinary getters',
        'gsTest_Misc/doc/Beans'             : 'bean.@a -- direct field access bypassing the getter',
        'gsTest_Misc/doc/Metaprogramming'   : 'Class.metaClass.newProperty = { } on an instance metaClass',
        'gsTest_Misc/doc/Operators'         : 'item.@value -- direct field access bypassing the getter',
        'gsTest_Misc/doc/Truth'             : 'new Object() is truthy in Groovy',
        'gsTest_Classes/AddCategories'      : 'use(Category) { } -- no category mechanism',
        'gsTest_Classes/AddingStuff'        : 'Class.metaClass.a = 5 / .static.c = { } -- runtime metaClass extension',
        'gsTest_Classes/Categories'         : 'use(Category) { } -- no category mechanism',
        'gsTest_Classes/DefaultMethodCall'  : 'obj() calling obj.call()',
        'gsTest_Classes/Inner'              : 'an inner class reading the outer instance\'s fields',
        'gsTest_Classes/Mixins'             : 'Class.mixin OtherClass',
        'gsTest_Classes/Names'              : 'class.name carrying the package, and class.superclass.name',
        'gsTest_Classes/PrimitiveArrays'    : 'new String[2] and Array.putAt',
        'gsTest_Classes/StartingDelegate'   : '@Delegate -- the delegate\'s methods are not forwarded',
        'gsTest_Classes/StringBufferClass'  : 'StringBuffer',
        'gsTest_Root/TestFileConversion'    : 'java.io.File -- no browser equivalent, and none wanted',
        'gsTest_Traits/Native'              : '@GsNative inside a trait',
        'gsTest_Traits/PrivateFields'       : 'a private trait field colliding by name with a method',
        'gsTest_Traits/Runtime'             : 'obj as Trait -- runtime trait application',
        'gsTest_Traits/UsingThis'           : 'this.method() from a trait, plus a spread call',
        'gsTest_Traits/WithTraits'          : 'obj.withTraits A, B',
        'gsTest_Traits/ObjectProperties'    : 'obj.properties listing trait-contributed properties',
    ]

    @Shared
    List<Map> cases = new JsonSlurper().parse(
        GroovyJsUpstreamCorpusSpec.getResourceAsStream('/groovyjs/gs-upstream.json'), 'UTF-8') as List<Map>

    def "the upstream resource is intact, and carries none of Dymico's preprocessor boilerplate"() {
        expect:
        cases.size() == 84
        cases.countBy { it.suite } == [
            gsTest_Misc: 14, gsTest_Classes: 20, gsTest_Root: 24, gsTest_Traits: 18, gsTest_Advanced1: 8]

        and: 'the injected broker block is gone -- if it comes back, every case measures the wrong thing'
        cases.every { !it.src.contains('_oRef') }
        cases.every { !it.src.contains('wrapWithTransactionWrap') }

        and: 'every listed gap names a case that exists'
        KNOWN_GAPS.keySet().every { k -> cases.any { "${it.suite}/${it.name}" == k } }
    }

    def "60 of the 84 upstream cases pass"() {
        when: 'the whole suite is run'
        def passed = cases.findAll { JsSandbox.transpileAndRun(it.src).success }

        then: 'the count is what the product records for this emitter, and ahead of GrooScript\'s own 55'
        passed.size() == 60
    }

    @Unroll
    def "#suite/#name transpiles and its own assertions hold"() {
        when:
        def run = JsSandbox.transpileAndRun(c.src)

        then:
        run.success

        where:
        c << cases.findAll { !KNOWN_GAPS.containsKey("${it.suite}/${it.name}".toString()) }
        name = c.name
        suite = c.suite
    }

    @Unroll
    def "#suite/#name is a known gap: #reason"() {
        expect: 'still unsupported -- if this now passes, delete the KNOWN_GAPS entry and the count above'
        !JsSandbox.transpileAndRun(c.src).success

        where:
        c << cases.findAll { KNOWN_GAPS.containsKey("${it.suite}/${it.name}".toString()) }
        name = c.name
        suite = c.suite
        reason = KNOWN_GAPS["${c.suite}/${c.name}".toString()]
    }
}
