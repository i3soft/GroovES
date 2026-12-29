---
type: index
updated: 2026-12-29
---

# GroovES

Groovy → ES6+ JavaScript transpiler, one library: `io.github.i3soft:grooves`. How to take part is in
[CONTRIBUTING.md](../CONTRIBUTING.md).

- [[goals]]: what GroovES is for and what it is not
- [llms.txt](../llms.txt): how to write Groovy that transpiles, on one page for an AI assistant; `LlmsTxtSpec` runs its examples
- [[decision-grab-is-inert]]: `@Grab` is disabled while parsing
- [[decision-coordinates]]: why `io.github.i3soft:grooves`
- [[decision-groovy-oracle]]: Groovy itself decides what correct output is
- [[decision-groovy-deviations]]: where the output differs from Groovy on purpose
- [[decision-static-compilation]]: the emitter is `@CompileStatic`, in methods small enough for the JIT
- [[decision-runtime-in-a-resource]]: the `D$` runtime is JavaScript files, three of them inlined only when used
- [[decision-whole-number-operators]]: operators are runtime helpers, except between whole numbers
- [[decision-vite-plugin]]: `vite-plugin/` is the npm package, and it runs Java
- [[decision-reverse]]: `reverse/` turns `@GsNative` methods into Groovy by rule, and runs both versions
- [[decision-source-map-marks]]: source positions travel in the emitted text and are read off the finished output
