package io.github.i3soft.grooves

import groovy.json.JsonSlurper
import spock.lang.Specification

/**
 * The map must name the right Groovy line for a JavaScript line wherever that line ends up.
 * A closure or class body is built apart from the statement that holds it, so the lines that
 * are hard to place are the ones inside such a body and every line after it.
 *
 * Each statement below carries a token that appears once in the Groovy and once in the
 * JavaScript, so a line is right exactly when the map leads from one token to the same token.
 */
class SourceMapLinesSpec extends Specification {

    static final String K = 'cla' + 'ss'

    static final String SOURCE = """
$K Shop {
    def items = [1, 2]
    def total() {
        def first = 'T01'
        items.each { it ->
            def inEach = 'T02'
            [1, 2].each { n ->
                def nested = 'T03'
            }
            def afterNested = 'T04'
        }
        def afterEach = 'T05'
        def pair = [items.collect { a ->
            def inFirst = 'T06'
            a
        }, items.findAll { b ->
            def inSecond = 'T07'
            b
        }]
        def afterPair = 'T08'
        def worker = new Runnable() {
            void run() {
                def inAnonymous = 'T09'
            }
        }
        def afterAnonymous = 'T10'
        return first
    }
    def later() {
        def inLater = 'T11'
    }
}
def top = { x ->
    def inTop = 'T12'
}
def last = 'T13'
"""

    static final List<String> TOKENS = (1..13).collect { 'T' + String.format('%02d', it) }

    def "every statement maps to its own Groovy line, inside and after closure and class bodies"() {
        given:
        def r = new GroovyJsEmitter('test').transpile(SOURCE)
        def js = (r.js as String).split('\n', -1) as List<String>
        def map = new JsonSlurper().parseText(r.map as String)
        def src = (map.sourcesContent[0] as String).split('\n', -1) as List<String>
        def segments = decode(map.mappings as String)

        when: 'each token is followed from its JavaScript line through the map'
        def found = [:]
        TOKENS.each { token ->
            int line = js.findIndexOf { it.contains('"' + token + '"') }
            def onLine = line >= 0 && line < segments.size() ? segments[line] : []
            found[token] = line < 0 ? 'not emitted' : !onLine ? 'no mapping' : src[onLine[0][1]].trim()
        }

        then:
        r.success
        found.findAll { token, groovyLine -> !groovyLine.contains("'" + token + "'") } == [:]
    }

    def "the marks that carry the positions are gone from the JavaScript"() {
        expect:
        !(new GroovyJsEmitter('test').transpile(SOURCE).js as String).contains('\uE000')
    }

    def "a source holding the mark's own character keeps it"() {
        when:
        def r = JsSandbox.transpileAndRun("def s = 'a\\uE000b'\nprintln 'OUT: ' + s.length() + ' ' + (int) s.charAt(1)")

        then:
        r.stdout.contains('OUT: 3 57344')
    }

    /** One list per generated line, each segment as [generated column, source line, source column]. */
    static List<List<int[]>> decode(String mappings) {
        def b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
        int srcLine = 0, srcCol = 0
        mappings.split(';', -1).collect { String genLine ->
            int genCol = 0
            (genLine ? genLine.split(',') as List<String> : []).collect { String segment ->
                List<Integer> fields = []
                int value = 0, shift = 0
                segment.each { ch ->
                    int digit = b64.indexOf(ch)
                    value |= (digit & 31) << shift
                    if (digit & 32) shift += 5
                    else { fields << ((value & 1) ? -(value >> 1) : (value >> 1)); value = 0; shift = 0 }
                }
                genCol += fields[0]; srcLine += fields[2]; srcCol += fields[3]
                [genCol, srcLine, srcCol] as int[]
            }
        }
    }
}
