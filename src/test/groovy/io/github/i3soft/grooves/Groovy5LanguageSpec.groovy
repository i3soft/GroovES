package io.github.i3soft.grooves

import spock.lang.Shared
import spock.lang.Specification
import spock.lang.Unroll

/**
 * The Groovy language up to version 5, checked against Groovy itself: 5, or 6 when built with it.
 *
 * Every case in {@code groovy5-language.txt} is run twice -- by the Groovy this project is built
 * with, and by the emitter's JavaScript -- and the {@code OUT:} lines must be the same. The cases
 * walk the language by construct: catch and switch forms, labels, loops, assignment forms,
 * operators, casts, GStrings, regex, closures and delegates, numbers, arrays, the collection GDK,
 * exceptions, classes, interfaces, traits, enums, records and sealed types.
 *
 * {@link #KNOWN_GAPS} are the cases where the two still differ, each with the reason. They are
 * asserted to STILL differ, so closing one fails here until its entry is deleted.
 */
class Groovy5LanguageSpec extends Specification {

    static final Map<String, String> KNOWN_GAPS = [
        gap_decimal_scale         : 'a BigDecimal keeps its scale (1.50, 3.30, 2.0); a JavaScript number does not',
        gap_double_prints_fraction: 'a whole double prints as 4.0 in Groovy and 4 in JavaScript',
        gap_exponent_literal      : '2e3 is the BigDecimal 2E+3 in Groovy and the number 2000 in JavaScript',
        gap_string_in_string      : "'ell' in 'hello' is a substring test here; Groovy compares the whole string",
        gap_string_equals_number  : "'1' == 1 is true here, as JavaScript's loose equality has it; false in Groovy",
        gap_call_on_null          : 'a method call on null returns null here; Groovy throws NullPointerException',
        gap_runtime_traits        : 'obj as Trait and obj.withTraits(Trait): a trait exists only inside the classes that implement it',
        gap_num_overflow          : 'an int does not wrap at 2^31; JavaScript has one number type',
        gap_num_long              : 'a long above 2^53 loses its last digits',
        gap_num_bigint            : 'a BigInteger above 2^53 loses its last digits',
        gap_num_int_div           : 'a division that does not end keeps 15 digits, not the 10 of BigDecimal',
        gap_localdate             : 'java.time is not in the runtime; the emitter warns',
        gap_duration              : 'java.time is not in the runtime; the emitter warns',
        gap_observable_configslurper: 'ConfigSlurper is not in the runtime; the emitter warns',
        gap_exception_stack       : 'a property of a missing list element is null here; Groovy throws NullPointerException',
        gap_arith_exception       : '1 / 0 is Infinity, as in JavaScript; Groovy throws ArithmeticException',
        gap_index_exception       : 'an array read out of range is null; Groovy throws ArrayIndexOutOfBoundsException',
        gap_missing_property      : 'an unknown property reads as null; Groovy throws MissingPropertyException',
        gap_gstring_lazy          : '"${-> x}" is evaluated once, when the string is built; Groovy evaluates it at every use',
    ]

    /** Gaps that Groovy 6 closed from its side: it now does what the emitted JavaScript always did. */
    static final Set<String> CLOSED_BY_GROOVY_6 = ['gap_string_in_string'] as Set

    /** Sources Groovy 6 no longer parses: it reads `(a & b) + x` as a cast to an intersection type. */
    static final Set<String> REJECTED_BY_GROOVY_6 = ['bitwise_ops', 'class_operators'] as Set

    static final boolean GROOVY_6 = GroovySystem.version.tokenize('.')[0].toInteger() >= 6

    @Shared
    List<Map> cases = parse(Groovy5LanguageSpec.getResourceAsStream('/groovyjs/groovy5-language.txt').getText('UTF-8'))

    /** {@code ### name} opens a case; the lines up to the next one are its source. */
    static List<Map> parse(String text) {
        text.split(/(?m)^### /).drop(1).collect { block ->
            int nl = block.indexOf('\n')
            [name: block.substring(0, nl).trim(), src: block.substring(nl + 1).trim()]
        }
    }

    def "every known gap names a case"() {
        expect:
        KNOWN_GAPS.keySet().every { k -> cases.any { it.name == k } }
    }

    @Unroll
    def "#name runs as it does in Groovy 5"() {
        when:
        def groovyRun = JsSandbox.runGroovy(c.src)

        then: 'Groovy accepts the case and prints something, or it proves nothing'
        groovyRun.success
        JsSandbox.outLines(groovyRun.stdout)

        when:
        def jsRun = JsSandbox.transpileAndRun(c.src)

        then:
        jsRun.success
        JsSandbox.outLines(jsRun.stdout) == JsSandbox.outLines(groovyRun.stdout)

        where:
        c << cases.findAll { !KNOWN_GAPS.containsKey(it.name) && !(GROOVY_6 && it.name in REJECTED_BY_GROOVY_6) }
        name = c.name
    }

    @Unroll
    def "#name is a known gap: #reason"() {
        when:
        def groovyRun = JsSandbox.runGroovy(c.src)
        def jsRun = JsSandbox.transpileAndRun(c.src)

        then: 'Groovy runs it'
        groovyRun.success

        and: 'and the emitter still differs -- if this now matches, delete the KNOWN_GAPS entry'
        !jsRun.success || JsSandbox.outLines(jsRun.stdout) != JsSandbox.outLines(groovyRun.stdout)

        where:
        c << cases.findAll { KNOWN_GAPS.containsKey(it.name) && !(GROOVY_6 && it.name in CLOSED_BY_GROOVY_6) }
        name = c.name
        reason = KNOWN_GAPS[c.name]
    }
}
