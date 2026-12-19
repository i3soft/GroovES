---
type: decision
status: current
updated: 2026-12-19
tags: [performance, emitter, runtime]
---

# Whole-number operands get JavaScript's own operators

An operator in Groovy means whatever its operands make it mean: `+` adds decimals without binary
noise, concatenates strings, joins lists, shifts dates and calls `plus()`. The emitter cannot see
the operand types of dynamic code, so every operator is a runtime helper (`D$.plus`, `D$.eq`,
`D$.lt` …) that decides when it runs.

The exception is an operand that is certainly a whole number: an integer literal, a local declared
`int`, `long`, `short` or `byte` in the function being emitted, or `+ - * %` of two of those. For
`+ - * %`, the comparisons, and the matching compound assignments, both sides being whole makes
the helper and the JavaScript operator give the same answer, so the operator is emitted. A counting
loop then runs at about 1.3 times hand-written JavaScript instead of 3.5 times.

**Why not more.** Parameters and fields declared `int` are left to the helpers: JavaScript callers
(a Vue template, a native handler) pass strings and nulls where Groovy would have refused the call,
and the helpers are what keep that working. `/` always goes through `D$.div`, since `7 / 2` is
`3.5` in Groovy and may need its noise removed. An `int` local read inside a closure is also left
alone; the emitter tracks the declaring function, not every enclosing one.

**How it is checked.** `whole_number_locals` and `whole_number_local_scopes` in
`groovy5-language.txt` run in Groovy and in the emitted JavaScript ([[decision-groovy-oracle]]);
the second covers a same-named parameter, untyped local and field in other functions.
