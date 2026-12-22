package io.github.i3soft.grooves

import spock.lang.Specification
import spock.lang.Unroll

import java.security.MessageDigest

/**
 * What the emitter writes for a program, pinned byte for byte.
 *
 * Each expected value is the md5 of the output without the {@code D$} runtime, whose behaviour the
 * specs that run the JavaScript check.
 *
 * The cases are the escaping-sensitive paths specifically: readLines/eachLine/replaceAll/matches,
 * backslash and $/backtick literals, nested GStrings, triple quotes, SimpleDateFormat quoted
 * literals, Set/Map operators, Date arithmetic, safe navigation, spread, curry, @Secured, traits,
 * inheritance with super, static init calling static, metaClass.methods, dynamic properties,
 * @GsNative verbatim bodies, operator overloading and async/await.
 *
 * If one of these fails after an intentional change to the emitter, the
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
        def r = new GroovyJsEmitter('ks1').withoutRuntime().transpile(src)

        then:
        r.success
        r.errors == []
        md5(r.js) == expected

        where:
        name           | src                                                                                                             | expected
        'preamble'     | 'def x = 1'                                                                                                     | 'b2f15d440073a5b0a6fc1e70acad7f20'
        'readLines'    | 'println "a\\nb\\nc".readLines().size()'                                                                        | '28cbe32c3b909b111684b731e3220698'
        'eachLine'     | 'def s = ""\n"a\\nb".eachLine { l -> s += l }\nprintln s'                                                       | '74072c96cc9d305bcbe59dd494dd7b2a'
        'replaceAll'   | 'println "a-b-c".replaceAll("-", "+")'                                                                          | '55e76e22bb5e0102bc566ce356a51b82'
        'replaceFirst' | 'println "aXbXc".replaceFirst("X", "-")'                                                                        | 'e4bd44f7c99a3e3bce85747596124165'
        'matches'      | 'println "abc123".matches("[a-z]+[0-9]+")'                                                                      | 'd9a9d45e608366ffd9d05821203c0169'
        'regexLiteral' | 'println ("a1b2" =~ /[0-9]/) ? "y" : "n"'                                                                       | '45ca3443a8b81534ae39f6e0ca1d1da2'
        'backslashStr' | 'println "path\\\\to\\\\file"'                                                                                  | 'c2229e85437d503173dca585adc89fb4'
        'dollarLiteral'| 'println "cost: \\$5 and `tick`"'                                                                               | 'ade33443c9584cada2301a604f784c45'
        'gstrNested'   | 'def m = [a: 1]\nprintln "v=${m.a} s=${"in" + "ner"}"'                                                          | 'a8b1c2a88a3681d44af1785038eccf93'
        'tripleQuote'  | 'def s = """line1\nline2"""\nprintln s'                                                                         | 'a6e52e743ffffa190ed777adbad89fb1'
        'dateFormat'   | 'println new Date(0).format("yyyy-MM-dd\'T\'HH:mm")'                                                            | '12fe6ac7745faba71dad8e657dab6cac'
        'dateParse'    | 'println Date.parse("yyyy-MM-dd", "2026-09-12")'                                                                | 'c91fe466b2c92e3e7d1f4c12185f9a08'
        'tokenize'     | 'println "a b  c".tokenize().join(",")'                                                                         | 'd074e29e3ffddc2e8c428ca760cb7f0f'
        'padLeft'      | 'println "5".padLeft(3, "0")'                                                                                   | '0acd8afd6e4e09ebe8805f00780b71b9'
        'setOps'       | 'def a = [1,2] as Set\nprintln (a + [3]).size() + "/" + (a - [1]).size()'                                       | '3843de876fc327a76047cb8c633893c0'
        'mapPlus'      | 'println ([a:1] + [b:2]).size()'                                                                                | '36b9b57ebfa20da3ef995b0092a3e49e'
        'datePlus'     | 'println (new Date(0) + 1).getTime()'                                                                           | '0a5aca638bccb6517408903684a71a15'
        'safeNav'      | 'def x = null\nprintln "" + x?.foo + "/" + x?.size()'                                                           | '77c79d0b55f9375bf816af958f9817b5'
        'spread'       | 'println [[a:1],[a:2]].a.join(",")'                                                                             | '9d7b35ad32057108abf4a1a318ad4760'
        'closureCurry' | 'def f = { a, b -> a + b }\nprintln f.curry(1)(2)'                                                              | '59ee9515ca05c9944d8a6958c94669ef'
        'await'        | 'def go() { def r = o.thing.load().await(); r }\nprintln "ok"'                                                  | 'b36c3d2e202c7a89570d1a0d213ebaa1'
        'secured'      | '@Secured([\'ROLE_X\'])\n' + K + ' Sx { def hi() { "x" } }\nprintln "ok"'                                      | 'b4f7e125837335d713650e58165e8021'
        'trait'        | 'trait Tt { def hi() { "T" } }\n' + K + ' Ut implements Tt {}\nprintln new Ut().hi()'                          | 'a330b8d6c38a2a153f9311d33c8c4517'
        'inherit'      | K + ' Pa { def hi() { "P" } }\n' + K + ' Ch extends Pa { def hi() { "C" + super.hi() } }\nprintln new Ch().hi()' | 'eba4d5f116456c9628619bceeb870b5c'
        'staticInit'   | K + ' Sc { static tag(x) { "T" + x }; static all = [a: tag(1)]; def go() { tag(2) } }\nprintln Sc.all.a'      | '9f3b809c5f851ad01caf1dc1ee0c0253'
        'metaMethods'  | K + ' Mm { def alpha() {}; def watchB() {} }\nprintln new Mm().metaClass.methods.findAll { it.name.startsWith("watch") }.size()' | 'c5cb45a1e70dd90e22610020b8f48a0c'
        'dynProp'      | K + ' Dp { def foo = "F" }\ndef d = new Dp()\ndef n = "foo"\nprintln d."${n}"'                                 | 'b7dceff90cd60c7a633fae1193bb5f70'
        'gsNative'     | K + ' Gn { @GsNative static String uid() {/* return "u" + Date.now(); */} }\nprintln Gn.uid()'                 | 'ec400b57fe469271d488667251b1b3d9'
        'operatorOv'   | K + ' Ov { def v = 1; def plus(x) { v + x } }\nprintln new Ov() + 2'                                          | '7790d6d40a918f8ce30d7716acafc0cd'
        'asyncAwait'   | 'def load() { def a = o.x.get().await()\n  def b = o.y.get().await()\n  a + b }\nprintln "ok"'                 | '51a5a468e78567fbc5a8b41b90a9fc1f'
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
        def first = a.transpile('def x = 1').js
        def other = b.transpile('println "5".padLeft(3, "0")').js
        a.transpile('def x = 1').js == first
        b.transpile('println "5".padLeft(3, "0")').js == other
        first != other
    }

    def "the runtime can be left out, and loaded on its own"() {
        when:
        def program = new GroovyJsEmitter('x').withoutRuntime().transpile('println([3, 1].sort())').js

        then:
        !program.contains('var D$ =')
        JsSandbox.runJs(GroovyJsEmitter.runtime() + program).stdout == '[1, 3]'
    }

    def "an ignored transformation has no effect"() {
        given:
        def src = 'class A { @Delegate List xs = [1, 2] }\nprintln "OUT: ${new A() instanceof List}"'

        expect:
        JsSandbox.runJs(new GroovyJsEmitter('x').transpile(src).js).stdout == 'OUT: true'
        JsSandbox.runJs(new GroovyJsEmitter('x').ignoring('Delegate').transpile(src).js).stdout == 'OUT: false'
    }

    def "what the output cannot do is a warning"() {
        expect:
        new GroovyJsEmitter('x').transpile(src).warnings.any { it.contains(name) }

        where:
        src                                                          | name
        'import java.time.OffsetTime\nprintln OffsetTime.now()'      | 'OffsetTime'
        'class A { @Delegate java.awt.Point p }'                     | '@Delegate'
    }
}
