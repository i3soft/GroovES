---
type: decision
status: current
updated: 2026-12-23
tags: [vite, npm]
---

# The Vite plugin is a folder here and runs Java

## Context

A Vue or React project is built with npm and Vite. GroovES is a Java library that returns a script, not a module.

## Decision

`vite-plugin/` is the npm package `vite-plugin-grooves`, with its own version. It is a plain folder, not a git submodule: a
change to the emitter and to the plugin is one pull request, and CI tests them together.

- **Java stays.** The package carries the GroovES and Groovy jars, about 9 MB, and keeps one Java process open for the life of
  the build. Starting Java for each file took seconds per file. `worker.groovy` reads the emitter's private flags and runtime
  parts; the plugin always ships with the emitter it was tested with, so they need not be public.
- **Groovy syntax only.** Groovy has no word for importing a JavaScript module, so `require('x')` with a plain string becomes
  an `import`. The last statement is the default export and top-level names are named exports.
- **One runtime.** The `D$` runtime is a virtual module, and each optional part another, imported by the files that use it.
- **The source map stays valid** because the plugin only adds lines after the program, and replaces `require('x')` with a name
  padded to the same length.
- **Two gaps in Vite are filled:** its scan for packages reads every script in a `.vue` file as JavaScript, and the Vue plugin
  does not notice that a Groovy script changed.

## Consequences

- `npm publish` needs the jars, which `prepack` builds.
- `<script setup>` is not supported: Vue's compiler rewrites it as JavaScript before a plugin sees it.
- `.github/workflows/test.yml` runs the plugin's tests on the oldest and the newest Vite it supports.
