package io.github.i3soft.grooves

import spock.lang.Requires
import spock.lang.Specification
import spock.lang.Unroll

/**
 * What Groovy 6 adds, checked against Groovy 6 itself: `./gradlew test -PgroovyVersion=6.0.2`.
 *
 * Works as {@link Groovy5LanguageSpec} does, which runs under Groovy 6 as well. The sources do not
 * parse in Groovy 5, so the whole spec is skipped there.
 */
@Requires({ GroovySystem.version.tokenize('.')[0].toInteger() >= 6 })
class Groovy6LanguageSpec extends Specification {

    static final Map<String, String> KNOWN_GAPS = [
        g6_async_method: 'a method that awaits returns a promise, which its caller has to await; in Groovy it blocks and returns the value',
    ]

    static List<Map> cases = Groovy5LanguageSpec.parse(Groovy6LanguageSpec.getResourceAsStream('/groovyjs/groovy6-language.txt').getText('UTF-8'))

    @Unroll
    def "#name runs as it does in Groovy 6"() {
        when:
        def groovyRun = JsSandbox.runGroovy(c.src)
        def jsRun = JsSandbox.transpileAndRun(c.src)

        then:
        groovyRun.success
        JsSandbox.outLines(groovyRun.stdout)
        JsSandbox.outLines(jsRun.stdout) == JsSandbox.outLines(groovyRun.stdout) || KNOWN_GAPS.containsKey(name)
        jsRun.success

        where:
        c << cases
        name = c.name
    }

    @Unroll
    def "#name is a known gap: #reason"() {
        expect: 'still different -- if this now matches, delete the KNOWN_GAPS entry'
        def src = cases.find { it.name == name }.src
        JsSandbox.outLines(JsSandbox.transpileAndRun(src).stdout) != JsSandbox.outLines(JsSandbox.runGroovy(src).stdout)

        where:
        name << KNOWN_GAPS.keySet()
        reason = KNOWN_GAPS[name]
    }
}
