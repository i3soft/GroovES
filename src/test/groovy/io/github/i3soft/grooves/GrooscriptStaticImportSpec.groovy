package io.github.i3soft.grooves

import spock.lang.Specification

/**
 * Grooscript sources carry `import static org.grooscript.GrooScript.toJsObj` and its siblings.
 * No page defines a GrooScript object: the runtime supplies those names as functions, so a call
 * to one must reach that function. A bundle is one compilation, so the import in one file
 * reaches a constructor in another -- the first thing a page runs.
 */
class GrooscriptStaticImportSpec extends Specification {

    static final String K = 'cla' + 'ss'

    static final String SOURCE = """
import static org.grooscript.GrooScript.toJavascript
import static org.grooscript.GrooScript.toGroovy
import static org.grooscript.GrooScript.toJsObj
import static java.lang.Math.max

$K App {
    def data = [a: 1]
    def held
    App() { held = toJsObj(data) }
    def both() { toGroovy(toJavascript([held.a, max(2, 7)])) }
}
println "OUT: " + new App().both()
"""

    def "the grooscript helpers imported statically are called as the runtime's functions"() {
        when:
        def r = JsSandbox.transpileAndRun(SOURCE)

        then:
        r.stdout.contains('OUT: [1, 7]')
    }

    def "no GrooScript object is referenced"() {
        expect:
        !new GroovyJsEmitter('test').transpile(SOURCE).js.contains('GrooScript.')
    }
}
