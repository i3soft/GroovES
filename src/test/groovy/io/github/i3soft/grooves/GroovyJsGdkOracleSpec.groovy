package io.github.i3soft.grooves

import groovy.json.JsonSlurper
import spock.lang.Shared
import spock.lang.Specification
import spock.lang.Unroll

/**
 * Checks the 474 pinned expectations in {@code v4-conformance.json} against the language they
 * claim to reproduce: for each case, what does REAL Groovy print?
 *
 * <b>Why this is the spec that could only be written here.</b> In the product those expectations
 * are strings in a service, generated once by running each expression through a GroovyShell and
 * copied in by hand -- the suite's own header says "do not hand-edit those". Nothing afterwards
 * re-checks them, so a mistyped expectation becomes the definition of correct and the emitter is
 * then "fixed" to match it. On this classpath Groovy is a test dependency, so the check runs on
 * every build and the pins cannot drift away from the language.
 *
 * {@link GroovyJsConformanceSpec} asks whether the emitter still does what it did. This asks
 * whether what it does is Groovy. Both are needed; neither substitutes for the other.
 *
 * Three groups:
 *  - most cases: Groovy prints exactly the pinned string.
 *  - {@link #NO_ORACLE}: Groovy REJECTS the source. These pin JavaScript-side behaviour Groovy has
 *    no opinion about, so the oracle is silent by construction.
 *  - {@link #DEVIATIONS}: Groovy runs and prints something else. Each entry carries the reason.
 *    The assertion is that the difference is STILL THERE -- closing one is a real change that has
 *    to delete its entry here.
 */
class GroovyJsGdkOracleSpec extends Specification {

    /**
     * Sources real Groovy rejects. The emitter is not wrong to run them: they exercise JavaScript
     * semantics a Dymico component depends on and Groovy cannot express.
     */
    static final Map<String, String> NO_ORACLE = [
        dyn_prop           : 'a dynamic property name reaching a method: d."${n2}" is a Closure here, MissingProperty in Groovy',
        dyn_this_hook      : 'a detached method re-bound to a foreign `this`, which is how a Vue lifecycle hook is invoked',
        method_extract     : 'b.get with no parens -- a Closure here, MissingProperty in Groovy',
        mm_chain           : 'methodMissing returning null and the call chaining on regardless',
        method_ref_value   : 'a bare method name stored in a map and called back',
        fn_builtin_leak    : 'obj.length / obj.name must NOT resolve to the JS Function built-ins; Groovy has no such property at all',
        fs_unknown_name    : 'an unresolved bare name inside a method body is falsy, and call(map) binds it',
        null_size_rule     : 'null?.toString().trim().size() short-circuits the WHOLE chain instead of throwing',
        null_size_direct   : 'the same short-circuit, written inline',
        user_getter        : 'g.label reaching getLabel() on a class with no such field',
        plus_map_nonplain  : 'map + foreign-prototype object',
        minus_map_nonplain : 'map - foreign-prototype object',
        gdk_cmp_null       : '"a".compareTo(null) returns 1 rather than throwing NPE',
        await_shape        : 'the async/await SHAPE of the emitted text; there is nothing to print',
    ]

    /**
     * Where the emitted JavaScript and Groovy genuinely disagree, and why.
     *
     * The assertion is only that they still disagree -- not what Groovy prints. Pinning Groovy's
     * side would make this spec depend on the JVM's default locale and time zone, which the date
     * cases are sensitive to, and the point of the entry is the REASON, not the other string.
     */
    static final Map<String, String> DEVIATIONS = [
        date_format         : 'new Date(2024, 0, 15) is Groovy\'s deprecated year-1900 constructor (so 3924); JS Date takes the full year',
        date_format_tokens  : 'same year-1900 constructor, which also moves the day-of-week token',
        date_plus_days      : 'same year-1900 constructor',
        date_minus_days     : 'same year-1900 constructor',
        date_clearTime      : 'same year-1900 constructor',
        gdk_cmp_str         : 'String.compareTo returns the code-point DIFFERENCE in Groovy ("z" vs "b" = 24), the sign in JS',
        js_math_round       : 'Math.floor(2.7) is the Double 2.0 in Groovy and prints as "2.0"; in JS it is 2',
        l_groupBy           : 'Groovy keeps insertion order in a LinkedHashMap; a JS object orders integer-like keys numerically',
        l_countBy           : 'same key ordering',
        m_groupBy           : 'same key ordering',
        m_countBy           : 'same key ordering',
        l_withIndex         : 'Groovy destructures each [value, index] pair into the closure\'s two parameters; here the pair arrives as the first argument',
        l_pop               : 'Groovy\'s List.pop takes from the HEAD (Stack semantics); JS Array.pop takes from the tail',
        l_push              : 'Groovy\'s List.push adds at the HEAD; JS Array.push adds at the tail',
        s2_split_regex      : 'split() receives the regex as a plain string, so /[0-9]/ matches nothing and the input comes back whole -- an emitter GAP, not a choice',
        metaclass_hides_gs  : 'metaClass.methods lists the class\'s own methods only; Groovy also lists the inherited Object methods',
        prop_isser_wins     : 'a read of q.active prefers isActive() here; Groovy returns the field',
    ]

    @Shared
    List<Map> cases = new JsonSlurper().parse(
        GroovyJsGdkOracleSpec.getResourceAsStream('/groovyjs/v4-conformance.json'), 'UTF-8') as List<Map>

    def "every name in the two lists exists in the suite"() {
        expect: 'a rename upstream must not silently drop a case out of the oracle'
        (NO_ORACLE.keySet() + DEVIATIONS.keySet()).every { name -> cases.any { it.name == name } }
    }

    @Unroll
    def "#name is pinned to what Groovy itself prints"() {
        when:
        def groovyRun = JsSandbox.runGroovy(c.src)

        then: 'real Groovy accepts it'
        groovyRun.success

        and: 'and prints exactly the pinned expectation'
        groovyRun.stdout.trim() == c.expect

        where:
        c << cases.findAll { !NO_ORACLE.containsKey(it.name) && !DEVIATIONS.containsKey(it.name) }
        name = c.name
    }

    @Unroll
    def "#name is outside the oracle: #reason"() {
        expect: 'real Groovy still rejects it -- if it now runs, this case can be oracled'
        !JsSandbox.runGroovy(c.src).success

        where:
        c << cases.findAll { NO_ORACLE.containsKey(it.name) }
        name = c.name
        reason = NO_ORACLE[c.name]
    }

    @Unroll
    def "#name still differs from Groovy: #reason"() {
        when:
        def groovyRun = JsSandbox.runGroovy(c.src)

        then: 'Groovy runs it'
        groovyRun.success

        and: 'and disagrees -- closing this gap is a real change that must delete the entry'
        groovyRun.stdout.trim() != c.expect

        where:
        c << cases.findAll { DEVIATIONS.containsKey(it.name) }
        name = c.name
        reason = DEVIATIONS[c.name]
    }
}
