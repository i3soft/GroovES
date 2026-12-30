<img src="docs/img/logo.svg" alt="" width="96" align="right">

# GroovES

[![Tests](https://github.com/i3soft/GroovES/actions/workflows/test.yml/badge.svg)](https://github.com/i3soft/GroovES/actions/workflows/test.yml)
[![Maven Central](https://img.shields.io/maven-central/v/io.github.i3soft/grooves)](https://central.sonatype.com/artifact/io.github.i3soft/grooves)

**Groovy in, modern JavaScript out.** GroovES transpiles Groovy source to ES6+ JavaScript —
`class`, `let`/`const`, template literals, `async`/`await` — with its own runtime (`D$`) for the
Groovy GDK and a real line+column source map. The output is self-contained: no library to load
in the browser.

**[Try it in your browser](https://grooves.dymi.co/)**

GroovES was inspired by [GrooScript](https://www.grooscript.org) by Jorge Franco, which proved
Groovy could run in the browser. GroovES is a fresh emitter rather than a fork: it targets
modern JavaScript, keeps Groovy maps as plain objects and lists as plain arrays, and ships no
`gs.*` runtime.

```groovy
class Greeter {
    String name
    String greet() { "Hello, ${name}!" }
}
def people = ['Ada', 'Grace', 'Linus'].collect { new Greeter(name: it) }
people.findAll { it.name.size() > 3 }.each { println it.greet() }
```

## Use it

GroovES is a Java 17+ library for Groovy 5 and Groovy 6, on
[Maven Central](https://central.sonatype.com/artifact/io.github.i3soft/grooves):

```groovy
repositories {
    mavenCentral()
}
dependencies {
    implementation 'io.github.i3soft:grooves:1.3.0'
}
```

```groovy
import io.github.i3soft.grooves.GroovyJsEmitter

def result = new GroovyJsEmitter('my-app').transpile(groovySource)
if (result.success) {
    println result.js      // the JavaScript, runtime included
    println result.map     // source map v3 (JSON)
    println result.warnings // what the source uses and the output cannot do
} else {
    println result.errors
}
```

One `GroovyJsEmitter` per transpile: it is a stateful AST walk. Cache by source hash if you
transpile the same code twice. The runtime adds about 33 KB gzipped to a file. For several files on
one page, write `GroovyJsEmitter.runtime()` to a file of its own and transpile the others with
`new GroovyJsEmitter('my-app').withoutRuntime()`. `VueFile` splits a `.vue` single-file component whose
`<script lang="groovy">` GroovES transpiles.

### With Vite, for Vue and React

[vite-plugin-grooves](vite-plugin/README.md) lets an npm project import `.groovy` files and use `<script lang="groovy">` in
`.vue` files, with live reload and source maps:

```js
import grooves from 'vite-plugin-grooves'
export default { plugins: [grooves(), vue()] }
```

## What it covers

GroovES follows Groovy 5 and 6. The tests run each construct below through Groovy itself and through
the emitted JavaScript, and the two must print the same.

- **Statements:** `if`/`else`, classic `for` with several clauses, `for (x in xs)`, `for (int i, x in xs)`,
  `while`, `do`/`while`, labelled `break` and `continue`, `switch` statements and expressions
  (`->`, `yield`, ranges, lists, classes, regex and closures as labels), `try`/`catch`/`finally`
  with typed and multi-type catches, try-with-resources, `assert cond : message`, `synchronized`
- **Assignment:** `def`, `var`, typed and `final` declarations, multiple assignment and swap,
  the `_` placeholder, every compound operator (`+=` … `**=`, `<<=`, `?=`)
- **Operators:** Groovy truth, `?:`, `?.`, `?[]`, `*.`, `*list`, `*:map`, `<=>`, `==`/`===`, `in`/`!in`,
  `instanceof`/`!instanceof` with pattern variables, `==>`, `=~`, `==~`, `~/pattern/`, ranges
  including `<..<`, `as`, casts, `.&` and `::` method references, and operator overloading
  (`plus`, `minus`, `multiply`, `div`, `remainder`, `power`, `leftShift`, `getAt`/`putAt`, `next`/`previous`,
  `compareTo`, `equals`, `asBoolean`, `isCase`, `call`, …)
- **Closures and lambdas:** `it`, default and varargs parameters, `delegate` and resolve
  strategies, `with`/`tap`, `curry`/`rcurry`/`ncurry`, `memoize`, `trampoline`, `>>` and `<<`
  composition, closures as single-method interfaces
- **Classes:** properties with getters and setters, constructors and `this(...)`/`super(...)`
  chaining, named-argument construction, overloading by arity and type, default parameters,
  varargs, static members and initialisers, instance initialisers, inner, nested and anonymous
  classes, abstract classes, `methodMissing`/`propertyMissing`, `.@` field access
- **Types:** interfaces with default and static methods, traits (state, `super` chains,
  `Trait.super.m()`), enums with fields, constructors and per-constant bodies, records (compact
  constructors, value equality, `toList`/`toMap`), sealed hierarchies
- **Exceptions:** Java's exception hierarchy as real classes, user exceptions, causes, `finally`
- **Strings and regex:** GStrings, multi-line and slashy strings, `printf`/`sprintf`/`String.format`,
  matchers with groups, `eachMatch`, `findAll`, `replaceAll` with closures
- **The everyday GDK** on lists, maps, sets, strings, numbers, ranges and dates: `each`, `collect`,
  `findAll`, `inject`, `groupBy`, `collate`, `sort`, `unique`, `withDefault`, `padLeft`, `tokenize`, …
- **Java names Groovy code leans on:** `Math`, `Integer`/`Long`/`Double`/`Boolean`/`Character`
  statics, `StringBuilder`, `Arrays`, `Collections`, `Objects`, `System.currentTimeMillis()`,
  static and star-static imports
- **AST transformations:** `@ToString`, `@EqualsAndHashCode`, `@Canonical`, `@Immutable`, `@TupleConstructor`,
  `@Builder` (default and simple strategy), `@Sortable`, `@Singleton`, `@Lazy`, `@Delegate`, `@Memoized`,
  `@TailRecursive`, `@AutoClone`, `@AutoImplement`, `@InheritConstructors`, `@NullCheck`, `@Newify`,
  `@Category`, `@OperatorRename` and the logging annotations
- **Categories and `metaClass`:** `use(Category) { }`, and methods and properties added to a class or an object
- **Java library names, added to the output when used:** `Optional`, streams and `Collectors`, `JsonOutput`,
  `JsonSlurper`, `JsonBuilder`, `Tuple`, `Expando`, `Random`, `UUID`, `Base64`, `URLEncoder`, `StringJoiner`,
  `PriorityQueue`, `EnumMap`, `EnumSet`, the `Atomic` classes
- **Dates** (1.3.0)**:** `Date` with Java's format patterns, `SimpleDateFormat`, `Calendar`, `use(TimeCategory) { 2.weeks.from.now }`,
  and `java.time`: `LocalDate`, `LocalDateTime`, `ZonedDateTime`, `Instant`, `Duration`, `Period`, `DateTimeFormatter` and the rest,
  with Groovy's operators on them
- **Groovy 6:** `async`/`await`, `yield return` generators, `for await`, `defer`, `val`, rest and map destructuring,
  `plusAssign` and the other compound-assignment operators, nested `copyWith`, and the new GDK methods
- `@GsNative` methods: a JavaScript body written verbatim in a block comment. [reverse](reverse/README.md) turns them into Groovy
- `x.await()` becomes `await`, and the function around it `async`
- Output that runs on iOS 13 WebViews: no `?.`/`??` in the emitted code, nothing newer than ES2020

### Where it differs from Groovy

JavaScript has one number type and no static types, and some differences are kept on purpose
([docs/decision-groovy-deviations.md](docs/decision-groovy-deviations.md)):

- Numbers print as JavaScript prints them: `2.0` is `2`, `1.50` is `1.5`, `2e3` is `2000`.
  Decimal arithmetic is still exact to 15 digits: `0.1 + 0.2` is `0.3`.
- Overloads are chosen by the arguments at run time, so `f(int)` and `f(long)` are one method.
- `'1' == 1` is true, `'ell' in 'hello'` is a substring test, and a method call on `null`
  returns `null`.
- A trait cannot be applied at run time (`obj as Trait`, `withTraits`).
- Whole numbers are exact to 2^53, and an `int` does not wrap at 2^31. `1 / 0` is `Infinity`.
- An unknown property reads as `null`, and so does an array index out of range.
- A method that awaits returns a promise, so its caller awaits it too.
- Dates are written in English, and a named time zone takes its rules from the browser's `Intl`.
- GINQ, `OffsetTime`, `ConfigSlurper` and XML are not supported.

Writing Groovy for GroovES with an AI assistant? Give it [llms.txt](llms.txt): what is supported, what differs and
examples that work, on one page.

`src/test` holds the evidence: about 1,800 tests, most of which run the emitted JavaScript (in QuickJS,
inside the JVM), many of them against what real Groovy prints, plus GrooScript's own test cases.

Transpiling never fetches or runs code: `@Grab` is ignored, so it is safe to transpile sources
you did not write.

## Take part

Found Groovy that transpiles to the wrong thing? [Open an issue](https://github.com/i3soft/GroovES/issues/new/choose)
with the few lines that show it. Fixes and new cases are welcome as pull requests from a fork:
[CONTRIBUTING.md](CONTRIBUTING.md) shows how, and most need only a few lines in a text file.

## Build

```
./gradlew build
./gradlew test -PgroovyVersion=6.0.2
```

Java 17+. The tests need nothing else installed.

## License

Apache License 2.0. See [NOTICE](NOTICE) for the GrooScript test cases included here.

GroovES is an independent project, not part of or endorsed by the Apache Software Foundation. Apache
Groovy and Groovy are trademarks of the Apache Software Foundation.
