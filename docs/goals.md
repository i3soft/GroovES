---
type: goals
updated: 2026-12-22
---

# Goals

- **Groovy you already write, running in a browser or WebView.** Output is plain modern
  JavaScript with its runtime inlined; nothing to install on the page.
- **Correct by execution, not by snapshot.** A case is only evidence when its emitted JavaScript
  has been run and compared with what Groovy prints. Every known gap is listed with its reason
  in the spec that pins it, and closing one fails that spec on purpose.
- **Safe on untrusted input.** Transpiling parses only; it never resolves dependencies or runs
  the source ([[decision-grab-is-inert]]).
- **Standalone.** The library depends on Groovy and nothing else, and its code, comments and
  tests name no application that uses it. `runtime.js` is copied into every output, so its
  comments are public wherever that output is served.

Not goals: full static typing semantics, the whole Java standard library in JavaScript, or source
compatibility with GrooScript's `gs.*` runtime.
