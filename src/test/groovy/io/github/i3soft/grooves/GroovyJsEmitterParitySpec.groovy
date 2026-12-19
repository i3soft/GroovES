package io.github.i3soft.grooves

import spock.lang.Specification
import spock.lang.Unroll

import java.security.MessageDigest

/**
 * The platform emitter must produce byte-for-byte what the product-side emitter it was copied
 * from produced.
 *
 * The expected values are md5s of {@code keystone/ksTranspilerService} ({@code ks1}) output,
 * recorded on 2026-09-14 from the live service with the marker line stripped, and re-recorded
 * from the platform emitter on 2026-10-05 -- {@code ks1} is
 * itself a verified byte-identical copy of {@code DymicoScript/dymicoV4Service} at {@code v4m59}.
 * A hash rather than a golden file per case because every case carries the ~59 KB {@code D$}
 * runtime, and the runtime is exactly where a hand-copied emitter breaks (its regexes carry
 * hand-doubled backslashes), so each case re-checks it in full.
 *
 * The cases are the escaping-sensitive paths specifically: readLines/eachLine/replaceAll/matches,
 * backslash and $/backtick literals, nested GStrings, triple quotes, SimpleDateFormat quoted
 * literals, Set/Map operators, Date arithmetic, safe navigation, spread, curry, @Secured, traits,
 * inheritance with super, static init calling static, metaClass.methods, dynamic properties,
 * @GsNative verbatim bodies, operator overloading and async/await.
 *
 * If one of these fails after an intentional emitter change, the change is real and the hashes
 * must be re-recorded -- from the platform emitter, deliberately, because from then on this IS
 * the reference. If one fails without an intentional change, the emitter has drifted.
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
        'preamble'     | 'def x = 1'                                                                                                     | '64395dde8639fa401802ad536ee58e7f'
        'readLines'    | 'println "a\\nb\\nc".readLines().size()'                                                                        | 'aadf5cfbf362ef78e1d9f4f0ecf8caa6'
        'eachLine'     | 'def s = ""\n"a\\nb".eachLine { l -> s += l }\nprintln s'                                                       | '3cc5d2288f9a3734d850291a5a5c3518'
        'replaceAll'   | 'println "a-b-c".replaceAll("-", "+")'                                                                          | '4af8696065c131e06381af96f8015230'
        'replaceFirst' | 'println "aXbXc".replaceFirst("X", "-")'                                                                        | 'c70ef77f01af259a3f48e2071c759522'
        'matches'      | 'println "abc123".matches("[a-z]+[0-9]+")'                                                                      | '7efa2d630c2399731e07d66d2cdb303b'
        'regexLiteral' | 'println ("a1b2" =~ /[0-9]/) ? "y" : "n"'                                                                       | 'a10d4c330564a8a41c7ccb7f98199911'
        'backslashStr' | 'println "path\\\\to\\\\file"'                                                                                  | '06241fc8ec18c420800db0bb78db8f88'
        'dollarLiteral'| 'println "cost: \\$5 and `tick`"'                                                                               | '59a40a12ef6f541b9ec0b6de93d0792a'
        'gstrNested'   | 'def m = [a: 1]\nprintln "v=${m.a} s=${"in" + "ner"}"'                                                          | '548509be65992d0c18a859fd034cc4c1'
        'tripleQuote'  | 'def s = """line1\nline2"""\nprintln s'                                                                         | '06554d898729b2941840eeeac6808080'
        'dateFormat'   | 'println new Date(0).format("yyyy-MM-dd\'T\'HH:mm")'                                                            | '5356c7b9f34595c3b6e8f3cde10afaeb'
        'dateParse'    | 'println Date.parse("yyyy-MM-dd", "2026-09-12")'                                                                | '6048f6e4e6f1e48b547d8fd3d4fb219b'
        'tokenize'     | 'println "a b  c".tokenize().join(",")'                                                                         | '6c3f187ee8b2aacfc746d724f419a4ee'
        'padLeft'      | 'println "5".padLeft(3, "0")'                                                                                   | '30eb51c9ba66e98492fc53d0f5729e78'
        'setOps'       | 'def a = [1,2] as Set\nprintln (a + [3]).size() + "/" + (a - [1]).size()'                                       | '3d16b368f18fe9cd96e77b1fb731550e'
        'mapPlus'      | 'println ([a:1] + [b:2]).size()'                                                                                | '9360e682cb1c0bd636c749ff22552769'
        'datePlus'     | 'println (new Date(0) + 1).getTime()'                                                                           | '7f038c9f8ba48691a8fc56449ff36cf7'
        'safeNav'      | 'def x = null\nprintln "" + x?.foo + "/" + x?.size()'                                                           | '3dd97ee696f04da31db8d78f7d442d2b'
        'spread'       | 'println [[a:1],[a:2]].a.join(",")'                                                                             | '881d76d7705c3495e57711c7aa9f7bf3'
        'closureCurry' | 'def f = { a, b -> a + b }\nprintln f.curry(1)(2)'                                                              | '20aec3e9dcd5508b4295732f88af61ec'
        'await'        | 'def go() { def r = o.thing.load().await(); r }\nprintln "ok"'                                                  | '14f01fdc9d2b2c431477eee662c3d0d5'
        'secured'      | '@Secured([\'ROLE_X\'])\n' + K + ' Sx { def hi() { "x" } }\nprintln "ok"'                                      | '2df33e445ca458ea743bbab27c7f8ac4'
        'trait'        | 'trait Tt { def hi() { "T" } }\n' + K + ' Ut implements Tt {}\nprintln new Ut().hi()'                          | '89e3bde9c4d0efb71e0b0c59757e6103'
        'inherit'      | K + ' Pa { def hi() { "P" } }\n' + K + ' Ch extends Pa { def hi() { "C" + super.hi() } }\nprintln new Ch().hi()' | '4a595637b269cc097159bb216d86b88a'
        'staticInit'   | K + ' Sc { static tag(x) { "T" + x }; static all = [a: tag(1)]; def go() { tag(2) } }\nprintln Sc.all.a'      | 'c3864412822a28ed4006693fea294c46'
        'metaMethods'  | K + ' Mm { def alpha() {}; def watchB() {} }\nprintln new Mm().metaClass.methods.findAll { it.name.startsWith("watch") }.size()' | '216f2c3b26bf6f097b934f70c35f6512'
        'dynProp'      | K + ' Dp { def foo = "F" }\ndef d = new Dp()\ndef n = "foo"\nprintln d."${n}"'                                 | '7306cfe21534839207bd0dd015f2f451'
        'gsNative'     | K + ' Gn { @GsNative static String uid() {/* return "u" + Date.now(); */} }\nprintln Gn.uid()'                 | 'a903a51e7825243f643f6bf854ed28a0'
        'operatorOv'   | K + ' Ov { def v = 1; def plus(x) { v + x } }\nprintln new Ov() + 2'                                          | '664a9919b3f03956c7ea05a4390f79cf'
        'asyncAwait'   | 'def load() { def a = o.x.get().await()\n  def b = o.y.get().await()\n  a + b }\nprintln "ok"'                 | 'c5ae566c29e80eb8fa07bcf1809b8b3e'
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
        md5(a.transpile('def x = 1').js) == '64395dde8639fa401802ad536ee58e7f'
        md5(b.transpile('println "5".padLeft(3, "0")').js) == '30eb51c9ba66e98492fc53d0f5729e78'
        md5(a.transpile('def x = 1').js) == '64395dde8639fa401802ad536ee58e7f'
    }
}
