package io.github.i3soft.grooves

import spock.lang.Specification
import spock.lang.Unroll

/** Every {@code groovy} example in llms.txt prints the same in JavaScript as in Groovy, without a warning. */
class LlmsTxtSpec extends Specification {

    @Unroll
    def "example #i runs"() {
        when:
        def groovy = JsSandbox.runGroovy(src)
        def js = JsSandbox.transpileAndRun(src)

        then:
        groovy.success
        js.success
        groovy.stdout.trim()
        js.stdout.trim() == groovy.stdout.trim()
        !new GroovyJsEmitter('x').transpile(src).warnings

        where:
        src << (new File('llms.txt').text =~ /(?s)```groovy\n(.*?)```/).collect { it[1] }
        i = src.readLines().find { it.contains('println') }.trim()
    }
}
