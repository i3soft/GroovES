# Changelog

## grooves-reverse 0.1.0

- Turns `@GsNative` methods, and JavaScript libraries, into Groovy, and runs both versions to show they do the same:
  [reverse](reverse/README.md).
- `npm run build` makes the same for a page, where the methods run in a sandboxed frame.

## vite-plugin-grooves 0.1.0

- `import` a `.groovy` file, or use `<script lang="groovy">` in a `.vue` file, in a [Vite](https://vite.dev) project:
  [vite-plugin](vite-plugin/README.md).

## 1.3.0

**Added**

- `java.time`: `LocalDate`, `LocalTime`, `LocalDateTime`, `Instant`, `ZoneId`, `ZoneOffset`, `OffsetDateTime`, `ZonedDateTime`,
  `Year`, `YearMonth`, `MonthDay`, `Month`, `DayOfWeek`, `Duration`, `Period`, `Clock`, `DateTimeFormatter`, `ChronoUnit`,
  `ChronoField`, `TemporalAdjusters`, with the operators Groovy adds (`date + 3`, `a >> b`, `a..b`, `upto`).
- `SimpleDateFormat`, `Calendar`, `GregorianCalendar`, `Locale` (English) and `use(TimeCategory) { 2.weeks.from.now }`.
- `Date`: `date[Calendar.YEAR]`, `set`, `copyWith`, `updated`, `upto`, `downto`, `format` and `parse` with a `TimeZone`.
- Constants from `import static T.*`.

**Fixed**

- `Date.format` and `Date.parse` read every pattern letter as Java does. `YYYY` is the week year and `DD` the day of the
  year; before, letters the runtime did not know were copied to the output.
- `Date.parse` reads month and day names, AM/PM and time zones, and throws `ParseException` on text that does not fit.
- `date + 1` adds a calendar day where the clocks change, and `dateA - dateB` counts calendar days.

## 1.2.0

**Added**

- Groovy 6: `async`/`await`, generators, `for await`, `defer`, rest and map destructuring, compound-assignment
  operators, nested `copyWith`, new GDK methods. Groovy 5 stays the default dependency.
- AST transformations, `use(Category)`, `metaClass` additions, streams, `Optional`, JSON and more of the
  Java library. What a program does not use is not in its output.
- `result.warnings` lists what the source uses and the output cannot do.
- `withoutRuntime()` and `GroovyJsEmitter.runtime()` for pages with several transpiled files.
- `ignoring('Delegate')` leaves the named transformations without effect.

**Fixed**

- Variables named after a JavaScript reserved word (`delete`, `function`, `with`, ...) produced invalid JavaScript.
- Maps keep the type and the order of keys that are not strings: `[2: 'b', 1: 'a']`.
- Sets, map keys and `unique()` compare with `equals`.
- Java regular expression syntax: inline flags, `\p{Alpha}`, `\Q..\E`, `\h`, possessive quantifiers.
- A `switch` whose case ends in a block, an `if` or a `try` returns that value.

**Changed**

- The emitted JavaScript is about 12% smaller for a large application.
- Code that carries a transformation annotation now gets its effect. Use `ignoring(...)` where an application
  relies on it having none.

## 1.1.3

- Source maps name the right Groovy line after closures and class bodies.
- Statically imported GrooScript helpers stay plain calls.

## 1.1.0

- Groovy 5 language coverage and a statically compiled emitter.

## 1.0.0

- First release.
