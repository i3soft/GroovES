---
type: decision
status: current
updated: 2026-12-22
tags: [testing, groovy5]
---

# Groovy 5 itself decides what correct output is

## Context

"Supports Groovy" is a claim about a language with hundreds of constructs. A hand-written
expected value records what its author believed Groovy prints, and several such beliefs turned
out wrong when checked (`%` calls `remainder`, not `mod`; `'ell' in 'hello'` is false).

## Decision

`src/test/resources/groovyjs/groovy5-language.txt` holds one small script per language
construct. `Groovy5LanguageSpec` runs each through the Groovy on the test classpath and through
the emitted JavaScript, and compares the `OUT:` lines. No expected output is stored.

A case the emitter cannot match is named `gap_*` and listed in `KNOWN_GAPS` with its reason.
Gaps are asserted to still differ, so closing one fails the spec until the entry is deleted.

## Consequences

- Adding language coverage is adding a case; the oracle supplies the answer.
- A case Groovy rejects fails, so the corpus cannot drift into syntax Groovy does not have.
- `./gradlew test -PgroovyVersion=6.0.2` checks every case against Groovy 6 as well. What only
  Groovy 6 parses is in `groovy6-language.txt`, and the emitter knows those nodes by name, since it
  is compiled against Groovy 5.

The reasons behind the gaps are in [[decision-groovy-deviations]].
