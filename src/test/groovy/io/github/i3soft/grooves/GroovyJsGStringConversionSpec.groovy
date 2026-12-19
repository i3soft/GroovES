package io.github.i3soft.grooves

import spock.lang.Specification
import spock.lang.Unroll

/**
 * A GString that is only an interpolation -- {@code def a = "${s}"} -- used as a value, the idiom
 * for "convert to String". The conformance cases only interpolate inside surrounding text that is
 * printed straight away; these use the converted value afterwards. Real Groovy is the oracle.
 */
class GroovyJsGStringConversionSpec extends Specification {

    @Unroll
    def "#name behaves as in Groovy"() {
        given:
        def groovy = JsSandbox.runGroovy(src)

        when:
        def js = JsSandbox.transpileAndRun(src)

        then:
        groovy.success
        js.success
        JsSandbox.outLines(groovy.stdout)
        JsSandbox.outLines(js.stdout) == JsSandbox.outLines(groovy.stdout)

        where:
        name                 | src
        'string_var'         | 'def s = "abc"\ndef a = "${s}"\nprintln "OUT: " + a'
        'string_length'      | 'def s = "abc"\ndef a = "${s}"\nprintln "OUT: " + a.length() + "|" + a.size()'
        'string_method'      | 'def s = "abc"\ndef a = "${s}"\nprintln "OUT: " + a.toUpperCase() + "|" + a.substring(1)'
        'string_equals'      | 'def s = "abc"\ndef a = "${s}"\nprintln "OUT: " + (a == s) + "|" + (a == "abc")'
        'number_to_string'   | 'def n = 5\ndef a = "${n}"\nprintln "OUT: " + (a + 1) + "|" + a.length()'
        'number_equals'      | 'def n = 5\ndef a = "${n}"\nprintln "OUT: " + (a == "5")'
        'null_to_string'     | 'def s = null\ndef a = "${s}"\nprintln "OUT: " + a + "|" + a.length()'
        'typed_string'       | 'def n = 7\nString a = "${n}"\nprintln "OUT: " + a + "|" + (a == "7")'
        'map_key'            | 'def k = "x"\ndef m = [:]\nm["${k}"] = 1\nprintln "OUT: " + m.x + "|" + m.containsKey("x")'
        'in_closure'         | 'def s = "abc"\ndef f = { "${s}" }\ndef a = f()\nprintln "OUT: " + a.length()'
        'class_field'        | 'class Gc { def s = "abc"; def conv() { def a = "${s}"; a.length() } }\nprintln "OUT: " + new Gc().conv()'
        'method_param'       | 'class Gp { def conv(v) { def a = "${v}"; a + "!" } }\nprintln "OUT: " + new Gp().conv(3)'
        'split'              | 'def s = "a,b"\ndef a = "${s}"\nprintln "OUT: " + a.split(",").size()'
        'explicit_toString'  | 'def w = "up"\ndef a = "read ${w}".toString()\nprintln "OUT: " + a + "|" + a.length()'
        'map_value'          | 'def it = [code: "C1", name: "N"]\ndef o = [label: "${it.code} - ${it.name}", value: 1]\nprintln "OUT: " + o.label + "|" + (o.label == "C1 - N")'
        'method_arg'         | 'def take(String p) { p.startsWith("/pet/") }\ndef id = 42\nprintln "OUT: " + take("/pet/${id}")'
        'returned'           | 'def lbl(n) { "${n}" }\nprintln "OUT: " + (lbl(3) == "3") + "|" + lbl(3).length()'
        'list_contains'      | 'def k = "b"\ndef l = ["a", "b"]\nprintln "OUT: " + l.contains("${k}".toString()) + "|" + l.indexOf("${k}".toString())'
        'switch_case'        | 'def n = 2\ndef a = "${n}"\ndef r\nswitch (a) { case "2": r = "two"; break; default: r = "other" }\nprintln "OUT: " + r'
        'two_vars'           | 'def a1 = "x"\ndef b1 = 1\ndef c = "${a1}${b1}"\nprintln "OUT: " + c + "|" + c.length()'
        'ternary_mixed'      | 'def t = "T"\ndef hit = [open: 1, total: 2]\ndef s = hit ? "${t} (${hit.open}/${hit.total})".toString() : (t as String)\nprintln "OUT: " + s'
        // forms of interpolation
        'dollar_no_braces'   | 'def s = "abc"\ndef a = "$s"\nprintln "OUT: " + a + "|" + a.length()'
        'dollar_dotted'      | 'def m = [x: "abc"]\ndef a = "$m.x"\nprintln "OUT: " + a + "|" + a.length()'
        'escaped_dollar'     | 'def s = "abc"\ndef a = "\\${s}"\nprintln "OUT: " + a + "|" + a.length()'
        'single_quoted'      | 'def a = \'${s}\'\nprintln "OUT: " + a + "|" + a.length()'
        'triple_quoted'      | 'def s = "abc"\ndef a = """${s}"""\nprintln "OUT: " + a + "|" + a.length()'
        'nested_gstring'     | 'def s = "abc"\ndef a = "${"${s}"}"\nprintln "OUT: " + a + "|" + a.length()'
        'lazy_closure'       | 'def s = "abc"\ndef a = "${-> s}"\nprintln "OUT: " + a.toString() + "|" + a.toString().length()'
        'method_call_expr'   | 'def s = " abc "\ndef a = "${s.trim()}"\nprintln "OUT: " + a + "|" + a.length()'
        'ternary_expr'       | 'def n = null\ndef a = "${n ?: "none"}"\nprintln "OUT: " + a + "|" + a.length()'
        'plus_assign'        | 'def a = "x"\ndef n = 1\na += "${n}"\nprintln "OUT: " + a + "|" + a.length()'
        // values of every common type
        'boolean_value'      | 'def b = true\ndef a = "${b}"\nprintln "OUT: " + a + "|" + (a == "true")'
        'decimal_value'      | 'def d = 1.5\ndef a = "${d}"\nprintln "OUT: " + a + "|" + a.length()'
        'negative_value'     | 'def d = -3\ndef a = "${d}"\nprintln "OUT: " + a + "|" + a.length()'
        'list_value'         | 'def l = [1, 2]\ndef a = "${l}"\nprintln "OUT: " + a + "|" + a.length()'
        'map_value_interp'   | 'def m = [a: 1]\ndef a = "${m}"\nprintln "OUT: " + a + "|" + a.length()'
        'empty_string'       | 'def s = ""\ndef a = "${s}"\nprintln "OUT: [" + a + "]|" + a.length() + "|" + (a ? "T" : "F")'
        // the converted value used afterwards
        'to_integer'         | 'def n = 12\ndef a = "${n}"\nprintln "OUT: " + (a.toInteger() + 1) + "|" + (a as Integer) + "|" + a.isNumber()'
        'string_ops'         | 'def s = "Ab"\ndef a = "${s}"\nprintln "OUT: " + a.padLeft(4, "*") + "|" + a.replace("A", "x") + "|" + (a * 2) + "|" + a.reverse()'
        'chars_each'         | 'def s = "ab"\ndef a = "${s}"\ndef r = []\na.each { r << it }\nprintln "OUT: " + r.join("-")'
        'regex_match'        | 'def s = "a1"\ndef a = "${s}"\nprintln "OUT: " + (a ==~ /a\\d/) + "|" + a.matches("a.")'
        'gstring_pattern'    | 'def d = "\\\\d"\ndef s = "a1"\nprintln "OUT: " + s.matches("a${d}") + "|" + s.replaceAll("${d}", "#")'
        'compareTo'          | 'def s = "b"\ndef a = "${s}"\nprintln "OUT: " + (a < "c") + "|" + (a > "a")'
        'collect'            | 'println "OUT: " + [1, 2].collect { "${it}" }.join(",") + "|" + [1, 2].collect { "${it}" }*.size().sum()'
        'list_literal'       | 'def x = 1\ndef l = ["${x}", "y"]\nprintln "OUT: " + l.join("") + "|" + l.size()'
        'sort_strings'       | 'def a = "b"\ndef b = "a"\nprintln "OUT: " + ["${a}", "${b}"].sort { it.toString() }.join(",")'
        'truthiness'         | 'def s = "0"\ndef a = "${s}"\nprintln "OUT: " + (a ? "T" : "F")'
        // component-shaped use: field, scope map, static, closure param
        'scope_assign'       | 'class Sc { def scope = [:]; def set(n) { scope.label = "${n}"; scope.label.length() } }\nprintln "OUT: " + new Sc().set(42)'
        'static_method'      | 'class St { static lbl(n) { "n=${n}" } }\nprintln "OUT: " + St.lbl(1) + "|" + St.lbl(1).length()'
        'property_name_map'  | 'def k = "x"\ndef m = [x: 1]\nm."${k}" = 2\nprintln "OUT: " + m."${k}" + "|" + m.x'
        'property_name_obj'  | 'class Pn { def x = 1 }\ndef p = new Pn()\ndef k = "x"\np."${k}" = 5\nprintln "OUT: " + p."${k}" + "|" + p.x'
        'dynamic_method'     | 'class Dm { def hi() { "H" } }\ndef n = "hi"\nprintln "OUT: " + new Dm()."${n}"()'
        'map_lookup'         | 'def k = "a"\ndef labels = [a: "A"]\nprintln "OUT: " + labels["${k}"] + "|" + labels."${k}"'
    }

    /**
     * Where Groovy itself does NOT treat a GString as the String it prints: GString.equals(String)
     * is false and its hashCode differs, so collection membership and String-keyed map lookups
     * miss. In the browser a GString is a plain JS string, so these hit -- which is what component
     * code means. A lazy "${-> x}" is evaluated once, when the string is built, because a JS string
     * cannot re-render itself. Pinned so a change to either side shows up here.
     */
    @Unroll
    def "#name: JS differs from Groovy's GString on purpose"() {
        when:
        def js = JsSandbox.transpileAndRun(src)
        def groovy = JsSandbox.runGroovy(src)

        then:
        js.success
        JsSandbox.outLines(js.stdout) == [expect]

        and: 'Groovy still disagrees'
        groovy.success
        JsSandbox.outLines(groovy.stdout) != [expect]

        where:
        name          | src                                                                                   | expect
        'in_operator' | 'def k = "b"\nprintln "OUT: " + ("${k}" in ["a", "b"])'                                | 'OUT: true'
        'equals'      | 'def k = "a"\nprintln "OUT: " + "${k}".equals("a")'                                   | 'OUT: true'
        'lazy_late'   | 'def s = "abc"\ndef a = "x${-> s}"\ns = "z"\nprintln "OUT: " + a'                     | 'OUT: xabc'
    }
}
