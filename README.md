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
    implementation 'io.github.i3soft:grooves:1.1.2'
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

GroovES follows Groovy 5. `Groovy5LanguageSpec` runs each construct below through Groovy itself
and through the emitted JavaScript, and the two must print the same.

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
- `@GsNative` methods: a JavaScript body written verbatim in a block comment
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
- AST transformations (`@ToString`, `@Canonical`, `@Delegate`, …), categories, runtime
  `metaClass` extension, GINQ and Java streams are not supported.

`src/test` holds the evidence: 1,400+ cases whose emitted JavaScript is executed (QuickJS, in the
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
