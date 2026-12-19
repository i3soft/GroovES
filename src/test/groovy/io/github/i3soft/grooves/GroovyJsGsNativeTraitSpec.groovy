package io.github.i3soft.grooves

import spock.lang.Specification

/**
 * A trait's @GsNative member is emitted inside every implementor, so its verbatim body must be
 * cut from the TRAIT's file. With the bundle parsed as separate parts it was cut from the
 * implementor's file at the trait's line numbers -- a slice of whatever sat there, here the
 * comment banners every Angular controller carries, which broke the whole bundle's syntax.
 */
class GroovyJsGsNativeTraitSpec extends Specification {

    static final String K = 'cla' + 'ss'

    def "a trait's @GsNative body comes from the trait's own part"() {
        given:
        def traitPart = 'trait Ng {\n    def plain() { 1 }\n    @GsNative\n    def angular() {/*\n        return "NATIVE_BODY";\n    */}\n}'
        def implPart = '/** ****************/\n/*   CONTROLLER    */\n/** ****************/\n' +
            K + ' Ctl implements Ng {\n    /******************/\n    /*   VARIABLES    */\n    /******************/\n    def roles = []\n}'
        def parts = [traitPart, implPart]
        def src = parts.collect { '\n' + it + '\n' }.join('')

        when:
        def r = new GroovyJsEmitter('test').transpile(src, null, parts)

        then:
        r.success
        r.js.contains('return "NATIVE_BODY";')
        !r.js.contains('VARIABLES')
    }
}
