package io.github.i3soft.grooves

import groovy.json.JsonSlurper
import spock.lang.Shared
import spock.lang.Specification
import spock.lang.Unroll

/**
 * The emitter's conformance suite: 474 cases whose emitted JavaScript must print exactly what the
 * case records, plus five gates that are about the SHAPE of the output rather than its result.
 *
 * The cases come from the product's {@code DymicoScript/dymicoV4TestService}, which is the suite
 * the emitter was developed against. They are pinned rather than oracled here because pinning is
 * what makes a REGRESSION visible: an emitter change that alters any of these 474 strings has
 * changed observable behaviour and has to say so. Whether each pinned string is what Groovy itself
 * would print is a separate question, asked by {@link GroovyJsGdkOracleSpec}.
 *
 * A few cases carry more than a source and an expectation:
 *  - {@code harness}: JavaScript prepended to the bundle, for a global the emitter cannot produce.
 *  - {@code jsMust} / {@code jsMustNot}: fragments the emitted TEXT must or must not contain, for
 *    behaviour this engine cannot observe. {@code await_shape} is the case: quickjs4j 0.0.6 has no
 *    event loop, so a resolved promise cannot be awaited here, and the async/await shape is pinned
 *    instead -- which method becomes {@code async}, and which deliberately does not.
 */
class GroovyJsConformanceSpec extends Specification {

    @Shared
    List<Map> cases = new JsonSlurper().parse(
        GroovyJsConformanceSpec.getResourceAsStream('/groovyjs/v4-conformance.json'), 'UTF-8') as List<Map>

    def "the conformance resource is intact"() {
        expect:
        cases.size() == 474
        cases.every { it.name && it.src && it.expect != null }
        cases*.name.toSet().size() == 474
    }

    @Unroll
    def "#name prints its recorded output"() {
        when:
        def run = JsSandbox.transpileAndRun(c.src, c.harness as String)

        then:
        run.success
        run.stdout.trim() == c.expect

        and: 'fragments the emitted text must contain, where the result alone cannot show it'
        (c.jsMust ?: []).every { run.js.contains(it) }
        (c.jsMustNot ?: []).every { !run.js.contains(it) }

        where:
        c << cases
        name = c.name
    }

    // =====================================================================
    // The five gates. Each is about the shape of the emitted code or how it
    // meets the world, which no single case's printed output can show.
    // =====================================================================

    def "gate: a foreign, non-plain object is not mistaken for an empty one"() {
        given: 'a grooscript-shaped map -- methods on the prototype, constructed by a plain function'
        def harness = '''
function GsMapSim() {}
GsMapSim.prototype.put = function(k, v) { this[k] = v; };
GsMapSim.prototype.size = function() { return Object.keys(this).length; };
var FOREIGN = new GsMapSim();
FOREIGN.labels = ["a", "b"];
FOREIGN.values = [1, 2];
'''

        when: 'Groovy asks the length guard every component asks of a socket response'
        def run = JsSandbox.transpileAndRun(
            'def check(d) { (d.length == 0) ? "EMPTY" : ("OK:" + d.labels.join(",")) }\nprintln "OUT: " + check(FOREIGN)',
            harness)

        then: 'the guard is false and own properties resolve -- a real response is not read as empty'
        run.success
        run.stdout.trim() == 'OUT: OK:a,b'
    }

    def "gate: an unknown bare name falls through to the global scope"() {
        when: 'components read vue, o and session as bare globals from inside a class'
        def run = JsSandbox.transpileAndRun(
            'class Fg { def read() { GLOBAL_MARK } }\nprintln "OUT: " + new Fg().read()',
            'var GLOBAL_MARK = "G";')

        then:
        run.success
        run.stdout.trim() == 'OUT: G'
    }

    def "gate: the output is iOS-13.0 safe"() {
        when: 'source that would tempt an emitter into optional chaining and nullish coalescing'
        def r = new GroovyJsEmitter('test').transpile('def a = [x: 1]\nprintln a?.x?.toString()\ndef c = null\nc ?= "d"')

        then: 'neither operator is emitted -- Safari 13 parses neither, and a parse error kills the bundle'
        r.success
        !r.js.contains('?.')
        !r.js.contains('??')
    }

    def "gate: @Secured classes are left out for a session without the role"() {
        given:
        def src = '@Secured(["ROLE_ADMIN"])\nclass SecA { def hi() { "A" } }\nclass SecB { def hi() { "B" } }\ndef a = new SecA()\ndef b = new SecB()\nprintln "OUT: " + b.hi()'

        when:
        def none = new GroovyJsEmitter('test').transpile(src, [] as Set, null)
        def admin = new GroovyJsEmitter('test').transpile(src, ['ROLE_ADMIN'] as Set, null)
        def unfiltered = new GroovyJsEmitter('test').transpile(src)

        then: 'the class is absent from the JS entirely, not merely guarded at runtime'
        !none.js.contains('SecA')
        none.js.contains('SecB')

        and: 'and present for a session that has the role, and when no filtering was asked for'
        admin.js.contains('SecA')
        unfiltered.js.contains('SecA')

        and: 'the rest of the bundle still runs -- statements referencing the excluded class are dropped'
        def run = JsSandbox.runJs(none.js)
        run.success
        run.stdout.trim() == 'OUT: B'
    }

    def "gate: a real source map is produced"() {
        when:
        def r = new GroovyJsEmitter('test').transpile('def a = 1\ndef b = 2\nprintln "OUT: " + (a + b)')

        then:
        r.map
        def j = new JsonSlurper().parseText(r.map)
        j.version == 3
        j.mappings
        j.mappings.size() > 0
        j.sources
        j.sourcesContent
    }

    @Unroll
    def "regression: #name matches Groovy"() {
        given:
        def groovy = JsSandbox.runGroovy(src)

        when:
        def js = JsSandbox.transpileAndRun(src)

        then:
        groovy.success
        js.success
        JsSandbox.outLines(groovy.stdout)
        JsSandbox.outLines(js.stdout) == JsSandbox.outLines(groovy.stdout)

        where:
        name                  | src
        'matcher_find'        | 'def s = "a1"\nprintln "OUT: " + (s =~ "\\\\d").find() + "|" + (s =~ /z/).find()'
        'matcher_find_var'    | 'def m = "a1" =~ /\\d/\nprintln "OUT: " + (m.find() ? "T" : "F")'
        'matcher_find_if'     | 'println "OUT: " + (("x" =~ /\\d/).find() ? "T" : "F")'
        'string_find_regex'   | 'println "OUT: " + "a1b2".find(/\\d/)'
        'spread_length'       | 'println "OUT: " + ["a", "bb"]*.length() + "|" + ["a", "bb"]*.length().sum()'
        'spread_length_null'  | 'println "OUT: " + ["a", null]*.length()'
        'safe_index'          | 'def a = "x/y/z".split("/"); def n = null\nprintln "OUT: " + a?[2] + "|" + n?[2]'
        'safe_index_chain'    | 'def m = [p: "a/b/c"]\nprintln "OUT: " + (m.p?.split("/")?[2] == "c")'
    }
}
