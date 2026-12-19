---
type: decision
status: current
updated: 2026-12-19
tags: [performance, jit]
---

# The emitter is statically compiled, in methods the JIT can take early

## Context

Transpiling is a tree walk: a few methods (`emitExpr`, `emitBinary`, `emitMethodCall`,
`emitStmt`) run once per AST node. Written as dynamic Groovy, every call in them went through an
`invokedynamic` call site with type guards, and a profile showed the time spread across those
guards rather than in any one method.

## Decision

`GroovyJsEmitter` and `SourceMapV3` are `@CompileStatic`. Only `transpile`, `parseModules`,
`bindingNames` and `securedRolesOf` are `@CompileDynamic`: they run once per transpile.

Per-node methods are kept small. HotSpot's C1 compiler gives up on a method that needs too many
virtual registers ("out of virtual registers in LIR generator"), and a method it gives up on is
interpreted until C2 reaches it. `emitExpr`, `emitBinary` and `emitMethodCall` each hit that
limit as single methods, which is why they are split (`emitOtherExpr`, `emitAssign`,
`emitCompoundAssign`, `emitImplicitCall`, `emitReceiverCall`, …). No method may approach
HotSpot's 8,000-bytecode limit, past which a method is never compiled at all.

## Consequences

Measured on a 4,049-line, 234 KB bundle (JDK 25, warm median of 12 runs):

| | dynamic | static |
|---|---|---|
| emit | 1,992 ms | 232 ms |
| source map | 235 ms | 4 ms |
| parse (Groovy's own parser) | 662 ms | 630 ms |
| total | 2,808 ms | 853 ms |
| first run in a new JVM | 9,373 ms | 3,647 ms |

Parsing is now most of the time and is Groovy's, not GroovES's; a caller with several source
files passes them as `parts` so they parse in parallel.

To check a change: run with `-XX:+PrintCompilation` and look for `COMPILE SKIPPED` on a
`GroovyJsEmitter` method, and for `invokedynamic` other than `cast` in `javap -c` output.
