---
type: decision
status: current
updated: 2026-12-22
tags: [runtime]
---

# The `D$` runtime is a JavaScript file

## Context

Every emitted file begins with the `D$` runtime: Groovy truth, equality, the GDK, exceptions,
closures' delegates, overload dispatch. It used to be a Groovy string constant inside the
emitter, where every regex backslash had to be doubled by hand and the JVM's 65,535-byte limit
on a string constant capped its size.

## Decision

The runtime is `src/main/resources/io/github/i3soft/grooves/runtime.js`, read once per JVM. It
is ordinary JavaScript: `node --check` parses it and an editor highlights it. Its comment lines
and indentation are left out of the output.

Two more files are inlined only when the program needs them: `runtime-meta.js` (AST
transformations, categories, `metaClass`) and `runtime-java.js` (streams, `Optional`, JSON, async).
The emitter sets a flag as it writes the first thing that uses one. The line
`// ---- program ----` ends the runtime in every output.

It opens with `D$.$v`, a version number, and is skipped only when a `D$` of at least that
version is already on the page, so a page that loads an older bundle first still gets the
runtime the newer bundle needs.

## Consequences

- The runtime must stay free of `?.` and `??` (iOS 13), which a gate in
  `GroovyJsConformanceSpec` checks on the whole output, comments and regexes included.
- `GroovyJsEmitterParitySpec`'s hashes cover the program only, so a runtime change does not touch
  them. Raise `$v` when emitted code starts to need a new helper.
