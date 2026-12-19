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
        'preamble'     | 'def x = 1'                                                                                                     | '4198254d6ab0f6799d7621a0de02f6fc'
        'readLines'    | 'println "a\\nb\\nc".readLines().size()'                                                                        | 'ef98e84ed99af79424a3e14190250b01'
        'eachLine'     | 'def s = ""\n"a\\nb".eachLine { l -> s += l }\nprintln s'                                                       | 'ad4488536d6cefd963471cf6dc411fa9'
        'replaceAll'   | 'println "a-b-c".replaceAll("-", "+")'                                                                          | '43abcf24356ce9afbdcf1038fbc99696'
        'replaceFirst' | 'println "aXbXc".replaceFirst("X", "-")'                                                                        | 'b3487253b8a47361755fd08e683d1696'
        'matches'      | 'println "abc123".matches("[a-z]+[0-9]+")'                                                                      | '7a408af28fdd3cfea4f5e7e1ccb82cad'
        'regexLiteral' | 'println ("a1b2" =~ /[0-9]/) ? "y" : "n"'                                                                       | '3137aa9628a295f78f59073875a51ca4'
        'backslashStr' | 'println "path\\\\to\\\\file"'                                                                                  | 'e04b8a8f7a72aa8c35a710d0c38b9992'
        'dollarLiteral'| 'println "cost: \\$5 and `tick`"'                                                                               | '0c849cb05e9bbf9925102c823ced1051'
        'gstrNested'   | 'def m = [a: 1]\nprintln "v=${m.a} s=${"in" + "ner"}"'                                                          | 'f187871aedf5f1dfe20d0736ba8c30c9'
        'tripleQuote'  | 'def s = """line1\nline2"""\nprintln s'                                                                         | '5e79d7d27213ad69be59e4ed2b9d9475'
        'dateFormat'   | 'println new Date(0).format("yyyy-MM-dd\'T\'HH:mm")'                                                            | '9cd4c85c9cea487baa4fe292c3ecd24f'
        'dateParse'    | 'println Date.parse("yyyy-MM-dd", "2026-09-12")'                                                                | 'ed90c8d71ff82aa25dc85a017f4b987d'
        'tokenize'     | 'println "a b  c".tokenize().join(",")'                                                                         | '9305bdcb8ea9a7b595f875b0094bcd0d'
        'padLeft'      | 'println "5".padLeft(3, "0")'                                                                                   | 'a9a427e268bb90155f4c7ce925299e6f'
        'setOps'       | 'def a = [1,2] as Set\nprintln (a + [3]).size() + "/" + (a - [1]).size()'                                       | 'dbcdd9de5a37db646cbab5ea93848682'
        'mapPlus'      | 'println ([a:1] + [b:2]).size()'                                                                                | 'a32f9274e83a28330bc6b606d5a79080'
        'datePlus'     | 'println (new Date(0) + 1).getTime()'                                                                           | '57123e2d4bd6a1669dfe6bdabd00b09f'
        'safeNav'      | 'def x = null\nprintln "" + x?.foo + "/" + x?.size()'                                                           | '08785057e6ed723b0700666377cc0223'
        'spread'       | 'println [[a:1],[a:2]].a.join(",")'                                                                             | '965cc490c16b3e86fa77fbe84f9d6061'
        'closureCurry' | 'def f = { a, b -> a + b }\nprintln f.curry(1)(2)'                                                              | 'da948b293911c1be249a785793c91e65'
        'await'        | 'def go() { def r = o.thing.load().await(); r }\nprintln "ok"'                                                  | '7b08dc1c3e0e005d40ad8cf575182989'
        'secured'      | '@Secured([\'ROLE_X\'])\n' + K + ' Sx { def hi() { "x" } }\nprintln "ok"'                                      | '47f6201708a26cf9fb9af5a619da60e0'
        'trait'        | 'trait Tt { def hi() { "T" } }\n' + K + ' Ut implements Tt {}\nprintln new Ut().hi()'                          | 'c421560e5cbe824e26cd027d84d847bc'
        'inherit'      | K + ' Pa { def hi() { "P" } }\n' + K + ' Ch extends Pa { def hi() { "C" + super.hi() } }\nprintln new Ch().hi()' | '42b5106dfc06e1951004819aa000f03a'
        'staticInit'   | K + ' Sc { static tag(x) { "T" + x }; static all = [a: tag(1)]; def go() { tag(2) } }\nprintln Sc.all.a'      | '5d96669a44769e026307df70841110d5'
        'metaMethods'  | K + ' Mm { def alpha() {}; def watchB() {} }\nprintln new Mm().metaClass.methods.findAll { it.name.startsWith("watch") }.size()' | '8d330531aa65a012c9ce1ffb380b8fe6'
        'dynProp'      | K + ' Dp { def foo = "F" }\ndef d = new Dp()\ndef n = "foo"\nprintln d."${n}"'                                 | 'cd39b7b7d29a5f3b59662f08e7b82414'
        'gsNative'     | K + ' Gn { @GsNative static String uid() {/* return "u" + Date.now(); */} }\nprintln Gn.uid()'                 | '2a3607c44eb1e318945f3d1ac2d265d0'
        'operatorOv'   | K + ' Ov { def v = 1; def plus(x) { v + x } }\nprintln new Ov() + 2'                                          | '2a79eb26567681d18623c49793db54c8'
        'asyncAwait'   | 'def load() { def a = o.x.get().await()\n  def b = o.y.get().await()\n  a + b }\nprintln "ok"'                 | '3c7d9d58e01df9726440b4017a33887c'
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
        md5(a.transpile('def x = 1').js) == '4198254d6ab0f6799d7621a0de02f6fc'
        md5(b.transpile('println "5".padLeft(3, "0")').js) == 'a9a427e268bb90155f4c7ce925299e6f'
        md5(a.transpile('def x = 1').js) == '4198254d6ab0f6799d7621a0de02f6fc'
    }
}
