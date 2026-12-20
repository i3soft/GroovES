---
type: index
updated: 2026-12-19
---

# GroovES

Groovy → ES6+ JavaScript transpiler, one library: `io.github.i3soft:grooves`.

- [[goals]]: what GroovES is for and what it is not
- [[decision-grab-is-inert]]: `@Grab` is disabled while parsing
- [[decision-coordinates]]: why `io.github.i3soft:grooves`
- [[decision-groovy-oracle]]: Groovy 5 itself decides what correct output is
- [[decision-groovy-deviations]]: where the output differs from Groovy on purpose
- [[decision-static-compilation]]: the emitter is `@CompileStatic`, in methods small enough for the JIT
- [[decision-runtime-in-a-resource]]: the `D$` runtime is `runtime.js`, not a string constant
- [[decision-whole-number-operators]]: operators are runtime helpers, except between whole numbers
- [[decision-source-map-marks]]: source positions travel in the emitted text and are read off the finished output
