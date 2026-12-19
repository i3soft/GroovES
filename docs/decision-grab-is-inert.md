---
type: decision
status: current
updated: 2026-12-19
tags: [security, parsing]
---

# `@Grab` is disabled while parsing

## Context

`GroovyJsEmitter` parses to Groovy's CONVERSION phase. `GrabAnnotationTransformation` is a global
AST transformation that runs at that phase: with Ivy on the classpath it resolves and downloads
the named artifact, adds it to the class loader, and then loads that jar's own global AST
transformations — which run. A transpiler fed source by a stranger (a playground, a build
service, a multi-tenant platform) would therefore run the stranger's code.

## Decision

`parseToAst` disables `groovy.grape.GrabAnnotationTransformation`. `GrabIsInertSpec` puts Ivy on
the test classpath so Grape is live, and asserts a `@Grab` of an artifact that does not exist
transpiles cleanly.

## Why not the obvious alternatives

**Disable every global transformation.** The others come from jars the embedding application
chose to put on its own classpath; only Grape brings in code from outside it.
**Leave it to the caller.** Every caller would have to know Grape runs at CONVERSION, and the
emitter has no use for a dependency.
