package io.github.i3soft.grooves

import spock.lang.Specification

/**
 * Transpiling must never fetch or load code. Groovy's @Grab runs at the CONVERSION phase the
 * emitter parses to, and a grabbed jar's global AST transforms are loaded and run -- so a source
 * handed to the transpiler by a stranger would be remote code execution. Ivy is on this test
 * classpath so that Grape is live here, as it is in an application that ships Ivy.
 */
class GrabIsInertSpec extends Specification {

    def "@Grab is ignored, not resolved"() {
        when:
        def r = new GroovyJsEmitter('test').transpile('''
@Grab('io.github.i3soft.grooves.nonexistent:never-published:0.0.1')
import java.util.List
println 'hi'
''')

        then:
        r.success
        r.js.contains('hi')
    }
}
