package io.github.i3soft.grooves

import groovy.json.JsonSlurper
import spock.lang.Specification

class SourceMapV3Spec extends Specification {

    def "VLQ encodes as the source map specification says"() {
        expect:
        SourceMapV3.vlq(0) == 'A'
        SourceMapV3.vlq(1) == 'C'
        SourceMapV3.vlq(-1) == 'D'
        SourceMapV3.vlq(15) == 'e'
        SourceMapV3.vlq(16) == 'gB'
        SourceMapV3.vlq(-16) == 'hB'
        SourceMapV3.vlq(1000) == 'w+B'
    }

    def "generates a revision 3 map with the source inline"() {
        given: 'generated line 0 col 0 <- source line 0 col 0; generated line 2 col 4 <- source line 1 col 2'
        def mappings = [[0, 0, 0, 0], [2, 4, 1, 2]]

        when:
        def json = SourceMapV3.generate(mappings, 'a.groovy', 'def x = 1\n  println x', 'a.js')
        def map = new JsonSlurper().parseText(json)

        then:
        map.version == 3
        map.file == 'a.js'
        map.sources == ['a.groovy']
        map.sourcesContent == ['def x = 1\n  println x']
        map.names == []
        // line 0: AAAA ; line 1: empty ; line 2: genCol +4, src 0, srcLine +1, srcCol +2
        map.mappings == 'AAAA;;IACE'
    }

    def "segments on one line are emitted in column order with deltas"() {
        when:
        def map = new JsonSlurper().parseText(SourceMapV3.generate([[0, 6, 0, 3], [0, 2, 0, 1]], 's', '', 'g'))

        then:
        map.mappings == 'EAAC,IAAE'
    }

    def "no mappings is an empty string, not an error"() {
        expect:
        new JsonSlurper().parseText(SourceMapV3.generate([], 's', '', 'g')).mappings == ''
        new JsonSlurper().parseText(SourceMapV3.generate(null, 's', '', 'g')).mappings == ''
    }
}
