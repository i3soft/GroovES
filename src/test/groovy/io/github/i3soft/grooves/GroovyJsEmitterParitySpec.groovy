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
        'preamble'     | 'def x = 1'                                                                                                     | 'a29bab39f8e83fba825b8e8b5eeca2a3'
        'readLines'    | 'println "a\\nb\\nc".readLines().size()'                                                                        | '6c36b63fd13d189dd281f85870574c67'
        'eachLine'     | 'def s = ""\n"a\\nb".eachLine { l -> s += l }\nprintln s'                                                       | 'c19949e9bcf3d65a54ea3c5aa1af522b'
        'replaceAll'   | 'println "a-b-c".replaceAll("-", "+")'                                                                          | '8f3b07b70b7faf1a380d282c3f37102a'
        'replaceFirst' | 'println "aXbXc".replaceFirst("X", "-")'                                                                        | '7dbb63f82240a8302bfabe8d3f770bc2'
        'matches'      | 'println "abc123".matches("[a-z]+[0-9]+")'                                                                      | 'dbe4da286160a58c1e5302ec2dfaff49'
        'regexLiteral' | 'println ("a1b2" =~ /[0-9]/) ? "y" : "n"'                                                                       | '337fdc140328094f2532433654d3c91f'
        'backslashStr' | 'println "path\\\\to\\\\file"'                                                                                  | 'c38cf1423202100f664b8d071a534575'
        'dollarLiteral'| 'println "cost: \\$5 and `tick`"'                                                                               | '35c10f3b4a1558e04065bbf9592702e5'
        'gstrNested'   | 'def m = [a: 1]\nprintln "v=${m.a} s=${"in" + "ner"}"'                                                          | '2244017d3a11e21ea8de9a9174c02952'
        'tripleQuote'  | 'def s = """line1\nline2"""\nprintln s'                                                                         | 'aaa39c868b13922420543cef54e584c0'
        'dateFormat'   | 'println new Date(0).format("yyyy-MM-dd\'T\'HH:mm")'                                                            | 'b75686d6c68f1593d1f2fbf73de021c9'
        'dateParse'    | 'println Date.parse("yyyy-MM-dd", "2026-09-12")'                                                                | '19c63ccf244c6e4711ea2074825ae825'
        'tokenize'     | 'println "a b  c".tokenize().join(",")'                                                                         | '1324b03083a0e3cd8719afddd9607eb3'
        'padLeft'      | 'println "5".padLeft(3, "0")'                                                                                   | '2f90fdaab090b500fb96dcc84b972c25'
        'setOps'       | 'def a = [1,2] as Set\nprintln (a + [3]).size() + "/" + (a - [1]).size()'                                       | '46c7a918180f61582f757a1235558f76'
        'mapPlus'      | 'println ([a:1] + [b:2]).size()'                                                                                | '1a1c547b784af1a491857c2ebaadee3a'
        'datePlus'     | 'println (new Date(0) + 1).getTime()'                                                                           | 'ce425a57903337e32257a6e653068b24'
        'safeNav'      | 'def x = null\nprintln "" + x?.foo + "/" + x?.size()'                                                           | '8f82381dfbffd61cd65f4e3e2ecb1d82'
        'spread'       | 'println [[a:1],[a:2]].a.join(",")'                                                                             | '7271e086b4e9381c85b8ba44c3c64f16'
        'closureCurry' | 'def f = { a, b -> a + b }\nprintln f.curry(1)(2)'                                                              | '798c6c348ab7593c3836178e3f81ec7b'
        'await'        | 'def go() { def r = o.thing.load().await(); r }\nprintln "ok"'                                                  | '46965b22ade8f426a918a2b0564d416d'
        'secured'      | '@Secured([\'ROLE_X\'])\n' + K + ' Sx { def hi() { "x" } }\nprintln "ok"'                                      | 'ad35e90b71f8850faa58e347645e002a'
        'trait'        | 'trait Tt { def hi() { "T" } }\n' + K + ' Ut implements Tt {}\nprintln new Ut().hi()'                          | '0f41bfb5ab67abd5cbaa4ba7646927ae'
        'inherit'      | K + ' Pa { def hi() { "P" } }\n' + K + ' Ch extends Pa { def hi() { "C" + super.hi() } }\nprintln new Ch().hi()' | '989d390b1d33033ae5eaacaa118676ec'
        'staticInit'   | K + ' Sc { static tag(x) { "T" + x }; static all = [a: tag(1)]; def go() { tag(2) } }\nprintln Sc.all.a'      | '4a5340fd5d539be4497d16b3d67aff46'
        'metaMethods'  | K + ' Mm { def alpha() {}; def watchB() {} }\nprintln new Mm().metaClass.methods.findAll { it.name.startsWith("watch") }.size()' | 'dc9560c98a69baffe920f7be96962e15'
        'dynProp'      | K + ' Dp { def foo = "F" }\ndef d = new Dp()\ndef n = "foo"\nprintln d."${n}"'                                 | '8b23eea7f86248547ba874f26f55ad1d'
        'gsNative'     | K + ' Gn { @GsNative static String uid() {/* return "u" + Date.now(); */} }\nprintln Gn.uid()'                 | '4113db69fa85be1dc9c826fb5b796ecc'
        'operatorOv'   | K + ' Ov { def v = 1; def plus(x) { v + x } }\nprintln new Ov() + 2'                                          | '8273812823b3e0c13a39114f7ff76a8c'
        'asyncAwait'   | 'def load() { def a = o.x.get().await()\n  def b = o.y.get().await()\n  a + b }\nprintln "ok"'                 | '78f8c351752cf625495ad4f297a6f8cc'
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
        md5(a.transpile('def x = 1').js) == 'a29bab39f8e83fba825b8e8b5eeca2a3'
        md5(b.transpile('println "5".padLeft(3, "0")').js) == '2f90fdaab090b500fb96dcc84b972c25'
        md5(a.transpile('def x = 1').js) == 'a29bab39f8e83fba825b8e8b5eeca2a3'
    }
}
