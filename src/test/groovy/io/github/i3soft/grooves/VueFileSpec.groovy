package io.github.i3soft.grooves

import spock.lang.Specification
import spock.lang.Unroll

class VueFileSpec extends Specification {

    static final String SFC = '''<template name="probe-counter">
  <div class="card">
    <template v-if="n > 0"><b>{{ n }}</b></template>
  </div>
</template>

<script lang="groovy">
/**
 * Also demonstrates scoped styles: the <style> block applies to this component only.
 */
class ProbeComponent {
    def n = 0
}
</script>

<style scoped>
.card { color: red; }
</style>
'''

    def "cuts the three sections"() {
        when:
        def s = VueFile.sections(SFC)

        then:
        s.template.attrs.trim() == 'name="probe-counter"'
        s.template.body.contains('<div class="card">')
        s.script.attrs.trim() == 'lang="groovy"'
        s.script.body.contains('class ProbeComponent')
        s.style.attrs.trim() == 'scoped'
        s.style.body.trim() == '.card { color: red; }'
    }

    def "a template keeps its nested <template v-if> blocks: the section runs to the LAST closing tag"() {
        expect:
        VueFile.sections(SFC).template.body.contains('<template v-if="n > 0"><b>{{ n }}</b></template>')
    }

    def "a section tag inside a comment does not open a section"() {
        given: 'the doc comment mentions the <style> block'
        def s = VueFile.sections(SFC)

        expect: 'the style section starts at the real tag, not inside the script'
        !s.style.body.contains('ProbeComponent')
        s.style.body.trim() == '.card { color: red; }'
    }

    def "line is the file line the section body starts on"() {
        expect:
        VueFile.sections(SFC).template.line == 0
        VueFile.sections(SFC).script.line == 6
    }

    def "JavaScript is the default script language"() {
        expect:
        VueFile.scriptLang(VueFile.sections('<script>\nclass A {}\n</script>').script) == 'js'
        VueFile.scriptLang(VueFile.sections('<script lang="groovy">\nclass A {}\n</script>').script) == 'groovy'
        VueFile.scriptLang(VueFile.sections("<script lang='Groovy'>\nclass A {}\n</script>").script) == 'groovy'
        !VueFile.isGroovyScript(VueFile.sections('<script lang="js">\nclass A {}\n</script>').script)
    }

    def "the class name is the first class the script declares"() {
        expect:
        VueFile.className(VueFile.sections(SFC).script) == 'ProbeComponent'
        VueFile.className(VueFile.sections('<script>\nvar x = 1;\n</script>').script) == null
        VueFile.className(null) == null
    }

    private static Map script(String body) { [attrs: '', body: body, line: 0] }

    @Unroll
    def "className reads a DECLARATION, not prose: #desc"() {
        expect:
        VueFile.className(script(body)) == expected

        where:
        desc                              | body                                                  | expected
        'plain'                           | 'class Foo {}'                                        | 'Foo'
        'indented'                        | '   class Foo {}'                                     | 'Foo'
        'annotated'                       | '@Secured([])\nclass Foo {}'                          | 'Foo'
        'abstract'                        | 'abstract class Foo {}'                               | 'Foo'
        'final'                           | 'final class Foo {}'                                  | 'Foo'
        'two annotations'                 | '@Secured(["ROLE_X"])\n@Other\nclass Foo {}'          | 'Foo'
        'extends'                         | 'class Foo extends Bar {}'                            | 'Foo'
        'class= in a comment'             | '/* uses class="x" markup */\nclass Foo {}'           | 'Foo'
        'prose above the declaration'     | '/** no class is declared twice */\nclass Foo {}'     | 'Foo'
        'line comment above'              | '// one class per status\nclass Foo {}'               | 'Foo'
        'a NAME in prose above'           | '/** the class Bar is not this one */\nclass Foo {}'  | 'Foo'
        'a word ENDING in the keyword'    | '/* see subclass rules */\nclass Foo {}'              | 'Foo'
        'prose only, no declaration'      | '/** no class is declared twice */'                   | null
        'line comment only'               | '// one class per status'                             | null
        'subclass only'                   | '/* see subclass rules */'                            | null
        'no class at all'                 | 'var x = 1;'                                          | null
    }

    def "a component whose doc comment discusses classes still resolves to itself"() {
        given: 'the shape that actually shipped broken -- two words that each trip the old scan'
        def body = '''/**
 * SfcComponent -- the base class for components.
 * A class declared by both bundles is a SyntaxError.
 */
class SfcComponent {
}'''

        expect:
        VueFile.className(script(body)) == 'SfcComponent'
    }

    def "the tag is the template's name, else the class name in kebab case"() {
        expect:
        VueFile.tag(VueFile.sections(SFC), 'ProbeComponent') == 'probe-counter'
        VueFile.tag(VueFile.sections('<template>\n<div/>\n</template>'), 'InvoiceListComponent') == 'invoice-list-component'
        VueFile.tag(VueFile.sections('<template>\n<div/>\n</template>'), 'Nav2Demo') == 'nav2-demo'
    }

    def "absent sections are null"() {
        when:
        def s = VueFile.sections('<template>\n<div/>\n</template>')

        then:
        s.template
        s.script == null
        s.style == null
    }

    def "an indented or unclosed tag is not a section"() {
        expect:
        VueFile.sections('  <template>\n<div/>\n</template>').template == null
        VueFile.sections('<script>\nclass A {}').script == null
        VueFile.sections(null) == [template: null, script: null, style: null]
    }
}
