---
type: decision
status: current
updated: 2026-12-19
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
is ordinary JavaScript: `node --check` parses it and an editor highlights it.

It opens with `D$.$v`, a version number, and is skipped only when a `D$` of at least that
version is already on the page, so a page that loads an older bundle first still gets the
runtime the newer bundle needs.

## Consequences

- The runtime must stay free of `?.` and `??` (iOS 13), which a gate in
  `GroovyJsConformanceSpec` checks on the whole output, comments and regexes included.
- A change to `runtime.js` changes every emitted file, so `GroovyJsEmitterParitySpec`'s hashes
  are re-recorded with it. Raise `$v` when emitted code starts to need a new helper.
