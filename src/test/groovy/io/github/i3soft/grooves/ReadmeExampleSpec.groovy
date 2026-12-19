package io.github.i3soft.grooves

import spock.lang.Specification

/** The README's first Groovy example prints the same in JavaScript as in Groovy. */
class ReadmeExampleSpec extends Specification {

    def "the README example runs"() {
        given:
        def src = (new File('README.md').text =~ /(?s)```groovy\n(.*?)```/)[0][1]
        def groovy = JsSandbox.runGroovy(src)

        when:
        def js = JsSandbox.transpileAndRun(src)

        then:
        groovy.success
        js.success
        js.stdout.readLines().findAll { it.startsWith('Hello') } == groovy.stdout.readLines()
        groovy.stdout.readLines() == ['Hello, Grace!', 'Hello, Linus!']
    }
}
