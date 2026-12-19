# GroovES

**Groovy in, modern JavaScript out.** GroovES transpiles Groovy source to ES6+ JavaScript —
`class`, arrow functions, `let`/`const`, template literals — with its own small runtime (`D$`)
for the Groovy GDK and a real line+column source map. The output is self-contained: no library
to load in the browser.

GroovES was inspired by [GrooScript](https://www.grooscript.org) by Jorge Franco, which proved
Groovy could run in the browser. GroovES is a fresh emitter rather than a fork: it targets
modern JavaScript, keeps Groovy maps as plain objects and lists as plain arrays, and ships no
`gs.*` runtime. It is the transpiler behind the [Dymico](https://dymi.co) platform's Groovy Vue components.

```groovy
class Greeter {
    String name
    String greet() { "Hello, ${name}!" }
}
def people = ['Ada', 'Grace', 'Linus'].collect { new Greeter(name: it) }
people.findAll { it.name.size() > 3 }.each { println it.greet() }
```

## Use it

```groovy
dependencies {
    implementation 'io.github.i3soft:grooves:1.0.0'
}
```

```groovy
import io.github.i3soft.grooves.GroovyJsEmitter

def result = new GroovyJsEmitter('my-app').transpile(groovySource)
if (result.success) {
    println result.js      // the JavaScript, runtime included
    println result.map     // source map v3 (JSON)
} else {
    println result.errors
}
```

One `GroovyJsEmitter` per transpile: it is a stateful AST walk. Cache by source hash if you
transpile the same code twice. `VueFile` splits a `.vue` single-file component whose
`<script lang="groovy">` GroovES transpiles.

## What it covers

- Classes, inheritance, traits, interfaces, static members, inner classes
- Closures with Groovy arity rules, `it`, delegation
- GStrings, ranges, spread (`*.`), safe navigation (`?.`), Elvis (`?:`), Groovy truth
- The everyday GDK on lists, maps, strings, numbers and dates: `each`, `collect`, `findAll`,
  `inject`, `groupBy`, `sort`, `unique`, `padLeft`, `tokenize`, `format`, …
- `@GsNative` methods: a JavaScript body written verbatim in a block comment
- Output that runs on iOS 13 WebViews: no `?.`/`??` in the emitted code, nothing newer than ES2020

`src/test` holds the evidence: 1,300+ cases whose emitted JavaScript is executed (QuickJS, in the
JVM) and compared with what real Groovy prints, plus GrooScript's own test suite.

Transpiling never fetches or runs code: `@Grab` is ignored, so it is safe to transpile sources
you did not write.

## Build

```
./gradlew build
```

Java 17+. Groovy 5 parses the source; Groovy 3 syntax and later is accepted.

## License

Apache License 2.0.
