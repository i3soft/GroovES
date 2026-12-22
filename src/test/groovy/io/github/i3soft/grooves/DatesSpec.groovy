package io.github.i3soft.grooves

import spock.lang.Shared
import spock.lang.Specification
import spock.lang.Unroll

/**
 * Date, SimpleDateFormat, Calendar, TimeCategory and java.time, checked against Groovy itself.
 *
 * Every case in {@code dates.txt} runs in real Groovy and as emitted JavaScript, and must print the same. The
 * sweep cases compare hundreds of pseudo-random dates, times and patterns each.
 */
class DatesSpec extends Specification {

    @Shared
    List<Map> cases = Groovy5LanguageSpec.parse(DatesSpec.getResourceAsStream('/groovyjs/dates.txt').getText('UTF-8'))

    @Unroll
    def "#name gives what Groovy gives"() {
        when:
        def groovyRun = JsSandbox.runGroovy(c.src)
        def jsRun = JsSandbox.transpileAndRun(c.src)

        then:
        groovyRun.error == null
        jsRun.error == null
        JsSandbox.outLines(groovyRun.stdout)
        JsSandbox.outLines(jsRun.stdout) == JsSandbox.outLines(groovyRun.stdout)

        where:
        c << cases
        name = c.name
    }

    // QuickJS has no Intl. This one knows the clock changes of two zones, as a browser would report them.
    static final String INTL = '''
globalThis.Intl = { DateTimeFormat: function(l, o){ var id = o && o.timeZone;
  if (o && id && id !== "Europe/Paris" && id !== "America/New_York") throw new RangeError("Invalid time zone");
  function sunday(y, m, n){ var d = new Date(Date.UTC(y, m, 1)), k = 1 + (7 - d.getUTCDay()) % 7; if (n > 0) return k + 7 * (n - 1); while (k + 7 <= 31) k += 7; return k; }
  function off(t){ var y = new Date(t).getUTCFullYear();
    if (id === "Europe/Paris") return t >= Date.UTC(y, 2, sunday(y, 2, -1), 1) && t < Date.UTC(y, 9, sunday(y, 9, -1), 1) ? 2 : 1;
    return t >= Date.UTC(y, 2, sunday(y, 2, 2), 7) && t < Date.UTC(y, 10, sunday(y, 10, 1), 6) ? -4 : -5; }
  return { resolvedOptions: function(){ return { timeZone: "UTC" }; },
    formatToParts: function(d){ var t = d.getTime(), x = new Date(t + off(t) * 3600000);
      return [["year", x.getUTCFullYear()], ["month", x.getUTCMonth() + 1], ["day", x.getUTCDate()], ["hour", x.getUTCHours()], ["minute", x.getUTCMinutes()], ["second", x.getUTCSeconds()]].map(function(p){ return { type: p[0], value: String(p[1]) }; }); } }; } };
'''

    def "a zone with clock changes gives what Java gives: gaps, overlaps, arithmetic across them"() {
        given:
        def src = '''
import java.time.*
import java.time.temporal.ChronoUnit
def p = ZoneId.of('Europe/Paris'), n = ZoneId.of('America/New_York'), out = []
['2026-01-15T12:00', '2026-07-15T12:00', '2026-03-29T01:59', '2026-03-29T02:00', '2026-03-29T02:30', '2026-03-29T03:00', '2026-10-25T01:59', '2026-10-25T02:30', '2026-10-25T03:00', '2026-03-08T02:30', '2026-11-01T01:30'].each { t ->
    [p, n].each { z -> def x = LocalDateTime.parse(t).atZone(z)
        println "OUT: " + [x, x.toInstant(), x.plusDays(1), x.plusHours(24), x.minusHours(1), x.withZoneSameInstant(z == p ? n : p), x.offset, x.withHour(2), x.toOffsetDateTime()] } }
def a = ZonedDateTime.of(2026, 3, 28, 12, 0, 0, 0, p), b = a.plusDays(1)
println "OUT: " + ChronoUnit.HOURS.between(a, b) + ' ' + ChronoUnit.DAYS.between(a, b) + ' ' + Duration.between(a, b) + ' ' + (a < b) + ' ' + ZonedDateTime.parse('2026-07-01T10:00+02:00[Europe/Paris]') + ' ' + LocalDateTime.parse('2026-10-25T02:30').atZone(p).withLaterOffsetAtOverlap()
def tz = TimeZone.getTimeZone('Europe/Paris')
println "OUT: " + new Date(1782000000000L).format("yyyy-MM-dd HH:mm Z", tz) + ' ' + tz.getOffset(1782000000000L) + ' ' + tz.rawOffset + ' ' + Date.parse('yyyy-MM-dd HH:mm', '2026-07-01 12:00', tz).time
try { ZoneId.of('Mars/Base') } catch (DateTimeException e) { println "OUT: " + e.class.simpleName }
'''
        when:
        def groovyRun = JsSandbox.runGroovy(src)
        def jsRun = JsSandbox.transpileAndRun(src, INTL)

        then:
        groovyRun.error == null
        jsRun.error == null
        JsSandbox.outLines(jsRun.stdout) == JsSandbox.outLines(groovyRun.stdout)
    }

    def "a named zone without Intl, and a language other than English, say so"() {
        expect:
        JsSandbox.transpileAndRun("import java.time.*\ntry { ZoneId.of('Europe/Paris') } catch (DateTimeException e) { println 'OUT: ' + e.message }").stdout.contains('needs Intl')
        JsSandbox.transpileAndRun("import java.text.*\ntry { new SimpleDateFormat('MMM', Locale.FRENCH) } catch (UnsupportedOperationException e) { println 'OUT: ' + e.message }").stdout.contains('English only')
    }

    def "the date library is in the output only when the source uses it"() {
        expect:
        new GroovyJsEmitter('t').transpile(src).js.contains('class LocalDate ') == used

        where:
        src                                                     || used
        'println new Date().format("yyyy")'                     || false
        'def period = 5; println period; def x = new Year()'    || false
        'class Duration { }; println new Duration()'            || false
        'import java.time.LocalDate\nprintln LocalDate.now()'   || true
        'import java.time.*\nprintln Year.now()'                || true
        'println java.time.LocalDate.now()'                     || true
        'println new Date()[Calendar.YEAR]'                     || true
        'println new Date().toLocalDate()'                      || true
    }

    def "an object with its own format() keeps it"() {
        expect:
        JsSandbox.outLines(JsSandbox.transpileAndRun('println "OUT: " + lib().format("DD MMM YYYY")', 'function lib(){ return Object.create({ format: function(p){ return "own " + p; } }); }').stdout) == ['OUT: own DD MMM YYYY']
    }
}
