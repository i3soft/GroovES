---
type: decision
status: current
updated: 2026-12-29
tags: [native, reverse, npm]
---

# Native JavaScript goes back to Groovy by rule, and by running both

## Context

`@GsNative` methods hold JavaScript in a comment: no compiler checks it and no Groovy tool reads it. Turning one into Groovy
by hand is easy to get almost right, because the same text often means something else: `if (list)`, `a.sort()`, `'a,,'.split(',')`.

## Decision

`reverse/` converts such methods. It is a Node package beside `vite-plugin/`, so the library keeps Groovy as its one dependency.

- **One fixed rule for each construct**, over the syntax tree acorn gives. No model writes code, so the same input always
  gives the same output and a wrong rule is fixed once.
- **Readable, and exact where a run needs it.** A rule that has a short spelling, right for the usual values, and an exact
  one, right for all, starts with the short one: `if (x)` before `if (Boolean(x))`. When a run differs, the spots that cause it
  are found by halves and only those are written out. Writing every spot out gives code nobody wants to maintain, which is
  what the conversion is for. The report lists what the short spots take for granted, and `--exact` writes all of them out.
- **What has no Groovy form stays JavaScript**: `nativeJs('...')` around that expression, or the method left as it was.
- **A conversion counts only when both versions ran and did the same**: at least 40 runs, up to 240 until every statement was
  reached, in a stand-in browser that writes down each call, assignment, result and error. The values it hands out follow
  from what the method does with them. The answer names what was not reached.
- **The differences GroovES has on purpose are accepted and listed**, for each method ([[decision-groovy-deviations]]).
  Anything else leaves the method native.
- **Going on where JavaScript throws is accepted, never ending is not.** Rounds of loops are counted, not timed, so the same
  method gets the same verdict on a slow machine.
- **The same code compares in Node and in a page.** `check.js` needs an empty JavaScript world and nothing else.
  `compare.js` makes one with `vm` in a worker thread, `compare.browser.js` with a worker in a sandboxed frame.
  `package.json`'s `browser` field picks one, and `test/browser.test.js` holds both to the same answers.
- **The tests plant faults.** `test/compare.test.js` breaks a conversion in one place and fails when the comparison does not
  notice. `test/rules.test.js` runs each rule's Groovy next to its JavaScript.

## Consequences

- A short spot is right for the values the runs tried, not proven for all. The list in the report says which values were left out.
- A library converts the same way, as one method that returns its exports. `test/libraries.test.js` uses three published ones
  before and after.
- Groovy cannot tell `null` from `undefined` in `===`, so a method that depends on it stays native unless a rule reads the
  value raw.
- Replacing the files is left to the person who runs it: the tool writes to a directory of its own.
