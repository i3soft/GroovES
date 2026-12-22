---
type: decision
status: current
updated: 2026-12-22
tags: [semantics, compatibility]
---

# Where the output differs from Groovy on purpose

## Context

The emitted code runs on JavaScript values: a Groovy list is an array, a map is a plain object,
every number is a double. Applications already in production depend on some behaviour that
follows from that. Each difference below was weighed against matching Groovy exactly.

## Decision

| Difference | Why it stays |
|---|---|
| A number prints as JavaScript prints it (`2.0` → `2`, `1.50` → `1.5`, `2e3` → `2000`) | Carrying a scale needs a BigDecimal type on every arithmetic path; a list of numbers would stop being a plain array of numbers. Arithmetic results are rounded to 15 significant digits instead, which makes `0.1 + 0.2` print `0.3`. |
| `Integer`, `Long`, `BigInteger` are "a whole number"; `Double`, `BigDecimal` are "a number" | There is one number type at run time, so overloads and `instanceof` can only tell whole from fractional. |
| `'1' == 1` is true | Values arriving from HTML inputs and JSON are strings; existing applications compare them to numbers. |
| `'ell' in 'hello'` is a substring test | Same: existing applications use it. Groovy compares the whole string. |
| A method call on `null` returns `null` | The GDK helpers are null-lenient so a missing value does not take a whole page down. `?.` behaves as in Groovy. |
| `split` reads a string separator as a regex only when it is written like one (an escape, a character class, a group, a quantifier, an alternation) | `'a.b'.split('.')` and `split('|')` are common and mean the literal character; as regexes they split on every character. A `~/pattern/` is always a regex. |
| A closure with several parameters receives a list element spread only when the sizes match; otherwise `(element, index)` | Groovy throws on a size mismatch; applications rely on the JavaScript-style index argument. |
| A trait cannot be applied at run time | A trait's members are copied into each implementing class when it is emitted; no trait object exists at run time. |
| Whole numbers are exact to 2^53, an `int` does not wrap, `1 / 0` is `Infinity` | One number type again; checking every result would slow all arithmetic for cases few programs meet. |
| An unknown property, a missing list element and an array index out of range read as `null` | Applications test for a missing value by reading it. |
| A lazy GString (`"${-> x}"`) is evaluated once, when the string is built | A string in the output is a JavaScript string. |
| A method that awaits returns a promise, which its caller has to await | JavaScript cannot block. In Groovy 6 `await` blocks and the caller gets the value. |
| Month and day names are English; a formatter for another `Locale` throws | Java's names for every language would be a large table in every page. |
| A named zone needs the engine's `Intl`; without it only offsets, `UTC` and the local zone work | The time-zone database is in every browser already. |

GINQ, `ConfigSlurper` and XML are out of scope: large JVM libraries with little use in a
browser. The emitter warns when a source imports a Java class the runtime has no counterpart for.

## Consequences

Each row is a `gap_*` case in `Groovy5LanguageSpec` or a `DEVIATIONS` entry in
`GroovyJsGdkOracleSpec`, so changing one is a visible, deliberate edit ([[decision-groovy-oracle]]).
