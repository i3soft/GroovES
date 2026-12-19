---
type: decision
status: current
updated: 2026-12-19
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

AST transformations, categories, runtime `metaClass` extension, GINQ and Java streams are out of
scope: they are compiler or JVM library features, not syntax ([[goals]]).

## Consequences

Each row is a `gap_*` case in `Groovy5LanguageSpec` or a `DEVIATIONS` entry in
`GroovyJsGdkOracleSpec`, so changing one is a visible, deliberate edit ([[decision-groovy-oracle]]).
