package io.github.i3soft.grooves

import spock.lang.Specification
import spock.lang.Unroll

import java.security.MessageDigest

/**
 * The emitter's output, pinned byte for byte.
 *
 * Each expected value is the md5 of the whole emitted file. A hash rather than a golden file per
 * case because every case carries the {@code D$} runtime, so each case re-checks the runtime in
 * full along with its own code.
 *
 * The cases are the escaping-sensitive paths specifically: readLines/eachLine/replaceAll/matches,
 * backslash and $/backtick literals, nested GStrings, triple quotes, SimpleDateFormat quoted
 * literals, Set/Map operators, Date arithmetic, safe navigation, spread, curry, @Secured, traits,
 * inheritance with super, static init calling static, metaClass.methods, dynamic properties,
 * @GsNative verbatim bodies, operator overloading and async/await.
 *
 * If one of these fails after an intentional change to the emitter or to {@code runtime.js}, the
 * change is real and the hashes must be re-recorded from this emitter, deliberately. If one fails
 * without an intentional change, the output has drifted.
 */
class GroovyJsEmitterParitySpec extends Specification {

    static final String K = 'cla' + 'ss'   // keep a literal class declaration out of string constants

    static String md5(String s) {
        MessageDigest.getInstance('MD5').digest(s.getBytes('UTF-8')).encodeHex().toString()
    }

    @Unroll
    def "emits ks1 output for #name"() {
        when:
        def r = new GroovyJsEmitter('ks1').transpile(src)

        then:
        r.success
        r.errors == []
        md5(r.js) == expected

        where:
        name           | src                                                                                                             | expected
        'preamble'     | 'def x = 1'                                                                                                     | 'dc6e519e52e1c34106f7c12b2ccaa9f9'
        'readLines'    | 'println "a\\nb\\nc".readLines().size()'                                                                        | '80394f26c585971aae0964e34a380f92'
        'eachLine'     | 'def s = ""\n"a\\nb".eachLine { l -> s += l }\nprintln s'                                                       | '29c191508ec5e9258bb1168255c2d392'
        'replaceAll'   | 'println "a-b-c".replaceAll("-", "+")'                                                                          | 'cfcb0a9507aae03488a63d7f9cd5f15d'
        'replaceFirst' | 'println "aXbXc".replaceFirst("X", "-")'                                                                        | '542441dd58b513a65bea69c72ea8538e'
        'matches'      | 'println "abc123".matches("[a-z]+[0-9]+")'                                                                      | '92c5e6019eca6c856bf7e2e246c57776'
        'regexLiteral' | 'println ("a1b2" =~ /[0-9]/) ? "y" : "n"'                                                                       | '3b770aaebe84f09331232927b37139b0'
        'backslashStr' | 'println "path\\\\to\\\\file"'                                                                                  | '54305339b5c66cbbb698341d1efb28c0'
        'dollarLiteral'| 'println "cost: \\$5 and `tick`"'                                                                               | '98d452d1099c6e006ede38f3420637e0'
        'gstrNested'   | 'def m = [a: 1]\nprintln "v=${m.a} s=${"in" + "ner"}"'                                                          | 'aee10ed73930b02df2f884e8a0e57862'
        'tripleQuote'  | 'def s = """line1\nline2"""\nprintln s'                                                                         | '7673509c639fb78b7b8dc8533bac7670'
        'dateFormat'   | 'println new Date(0).format("yyyy-MM-dd\'T\'HH:mm")'                                                            | '66674954ecc94b1ad0322deb1b3c396c'
        'dateParse'    | 'println Date.parse("yyyy-MM-dd", "2026-09-12")'                                                                | 'beee19bc24a3e3d8e819f96fac3849a6'
        'tokenize'     | 'println "a b  c".tokenize().join(",")'                                                                         | '6cdf40f82cd20587353cdaf075b4fb26'
        'padLeft'      | 'println "5".padLeft(3, "0")'                                                                                   | '59b9fcf786e774708bc17070a16ace0c'
        'setOps'       | 'def a = [1,2] as Set\nprintln (a + [3]).size() + "/" + (a - [1]).size()'                                       | 'c459219e4211bb41c42422b5a0a78594'
        'mapPlus'      | 'println ([a:1] + [b:2]).size()'                                                                                | '4a3a67ade8be2241f111f93fd8c163ef'
        'datePlus'     | 'println (new Date(0) + 1).getTime()'                                                                           | '5130dab25387596d987a3cff2b44da0e'
        'safeNav'      | 'def x = null\nprintln "" + x?.foo + "/" + x?.size()'                                                           | 'e70f32516ca4d052242901e3b0329345'
        'spread'       | 'println [[a:1],[a:2]].a.join(",")'                                                                             | '3c8e1707a5cf6bc6d60c955862acff8e'
        'closureCurry' | 'def f = { a, b -> a + b }\nprintln f.curry(1)(2)'                                                              | '1c070f386d80724f0d68236cdfca6942'
        'await'        | 'def go() { def r = o.thing.load().await(); r }\nprintln "ok"'                                                  | '4af3462f235990a4401e3b01d3c80607'
        'secured'      | '@Secured([\'ROLE_X\'])\n' + K + ' Sx { def hi() { "x" } }\nprintln "ok"'                                      | 'f501facd32b41cf351c29915f0c68388'
        'trait'        | 'trait Tt { def hi() { "T" } }\n' + K + ' Ut implements Tt {}\nprintln new Ut().hi()'                          | '116e5fd8a8956baf84a922be07010f87'
        'inherit'      | K + ' Pa { def hi() { "P" } }\n' + K + ' Ch extends Pa { def hi() { "C" + super.hi() } }\nprintln new Ch().hi()' | 'c1b92f021a84c7e2026d16d805601b8f'
        'staticInit'   | K + ' Sc { static tag(x) { "T" + x }; static all = [a: tag(1)]; def go() { tag(2) } }\nprintln Sc.all.a'      | '103d276903de29a62fab1b2fef68de31'
        'metaMethods'  | K + ' Mm { def alpha() {}; def watchB() {} }\nprintln new Mm().metaClass.methods.findAll { it.name.startsWith("watch") }.size()' | 'caee5a34e79c4284810c6192cc941728'
        'dynProp'      | K + ' Dp { def foo = "F" }\ndef d = new Dp()\ndef n = "foo"\nprintln d."${n}"'                                 | '562cdabb29cc02c84dd6a7e24f5d9ffb'
        'gsNative'     | K + ' Gn { @GsNative static String uid() {/* return "u" + Date.now(); */} }\nprintln Gn.uid()'                 | 'a6265cc420b69331e0d9083387ef36a3'
        'operatorOv'   | K + ' Ov { def v = 1; def plus(x) { v + x } }\nprintln new Ov() + 2'                                          | 'a5d224ca212eea038822c07d73eed45c'
        'asyncAwait'   | 'def load() { def a = o.x.get().await()\n  def b = o.y.get().await()\n  a + b }\nprintln "ok"'                 | 'c4f3393bf5810e38a24c58278e9e0c2b'
    }

    def "a source map is produced, with the source inline"() {
        when:
        def r = new GroovyJsEmitter('test').transpile('def x = 1\nprintln x')

        then:
        r.success
        r.map.contains('"version":3')
        r.map.contains('"sourcesContent":["def x = 1\\nprintln x"]')
        r.map.contains('"mappings":"')
        !r.map.contains('"mappings":""')
    }

    def "the result carries the version it was constructed with"() {
        expect:
        new GroovyJsEmitter('p9.9.9').transpile('def x = 1').source == 'p9.9.9'
    }

    def "a syntax error is a failed result, not an exception"() {
        when:
        def r = new GroovyJsEmitter('test').transpile('def bump() { n = n + }')

        then:
        !r.success
        r.errors
        r.errors[0].contains("Unexpected input: '+'")
    }

    def "each emitter instance is independent"() {
        given: 'two emitters used in interleaved fashion'
        def a = new GroovyJsEmitter('x')
        def b = new GroovyJsEmitter('x')

        expect: 'the same source gives the same output from each, unaffected by the other'
        md5(a.transpile('def x = 1').js) == 'dc6e519e52e1c34106f7c12b2ccaa9f9'
        md5(b.transpile('println "5".padLeft(3, "0")').js) == '59b9fcf786e774708bc17070a16ace0c'
        md5(a.transpile('def x = 1').js) == 'dc6e519e52e1c34106f7c12b2ccaa9f9'
    }
}
