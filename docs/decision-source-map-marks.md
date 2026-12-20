---
type: decision
status: current
updated: 2026-12-19
tags: [source-map, emitter]
---

# Source positions travel in the text as marks

A mapping says "this place in the JavaScript came from that place in the Groovy". The emitter
knows the Groovy place when it starts a statement, a method or a class. It does not know the
JavaScript place: a closure or class body is built in a side buffer, returned as a string, and
written later inside an expression of any length, possibly more than once.

So `mapLine` writes a numbered mark into the text (U+E000, the number, U+E001) and keeps the
source position under that number. When the output is complete, `resolveMarks` walks it once,
takes each mark out, and records the line and column where it stood. A mark that is duplicated
with its text yields two mappings, and one whose text is dropped yields none; both are right.

**Why not count lines while writing.** That is what the emitter did. A buffered body's lines were
not counted, so every statement after a multi-line closure was mapped too high by the length of
that closure, and statements inside it were off by the lines written before the body. On 91 real
components built as one bundle, 2% of method and local declarations mapped to their own line.
Counting correctly would mean every string that crosses a buffer carrying its mappings with it;
the mark is that, with the string itself as the carrier.

**Limits.** A mark sits at the start of a statement's first line, so the lines of a statement
that follow its first carry no mapping of their own. A source containing U+E000, digits and U+E001
in that order, with the digits naming a mark, would lose those characters; a lone U+E000 is kept.

**How it is checked.** `SourceMapLinesSpec` follows a token on each statement from the JavaScript
through the map back to the Groovy, inside and after closure and anonymous class bodies.
