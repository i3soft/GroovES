# Contributing to GroovES

Bug reports, missing Groovy features, documentation and code are all welcome.

## Which way in

| You have | Do this |
|---|---|
| A bug, or Groovy code that transpiles to the wrong thing | [Open an issue](https://github.com/i3soft/GroovES/issues/new/choose) |
| A Groovy feature you need | Open an issue first, so we can agree what it should do |
| A small fix: a typo, a GDK method, a failing case | Go straight to a pull request |
| A larger change | Open an issue before you write it |
| A security problem | Report it privately, see [SECURITY.md](SECURITY.md) |

The best bug report is a few lines of Groovy, what Groovy prints, and what the JavaScript prints.

## Send a pull request

1. Fork the repository and clone your fork.
2. Create a branch from `main`: `git checkout -b fix-collate`.
3. Add a case that fails, then make it pass.
4. Run `./gradlew test`.
5. Push the branch to your fork and open a pull request against `main`.

Keep a pull request to one subject, and say in it what the output did before and what it does now.

## Add a case

Groovy itself decides what correct output is. A case is a name and a script that prints lines
starting with `OUT:`. It runs in real Groovy and as the emitted JavaScript, and both must print
the same. Most cases need no test code, only an entry in
`src/test/resources/groovyjs/groovy5-language.txt`:

```
### collate_keeps_the_remainder
println "OUT: " + [1, 2, 3].collate(2)
```

Syntax and methods that need Groovy 6 go in `groovy6-language.txt`, which runs with
`./gradlew test -PgroovyVersion=6.0.2`.

## Where things are

| Path | What it is |
|---|---|
| `src/main/groovy/.../GroovyJsEmitter.groovy` | Walks the Groovy AST and writes the JavaScript |
| `src/main/resources/.../runtime.js` | The `D$` runtime, part of every output |
| `src/main/resources/.../runtime-meta.js` | AST transformations, categories, `metaClass`; added when used |
| `src/main/resources/.../runtime-java.js` | Streams, `Optional`, JSON, async and more; added when used |
| `vite-plugin/` | The npm package for Vite, tested with `npm run jars && npm test` |
| `reverse/` | Turns `@GsNative` methods into Groovy, tested with `npm run jars && npm test` |
| `docs/` | Why things are the way they are, starting at `docs/index.md` |

## Rules the code follows

- The output runs on iOS 13 WebViews: nothing newer than ES2020, and no `?.` or `??`.
- Transpiling never runs or downloads anything named in the source.
- The emitter is `@CompileStatic`, in methods small enough for the JIT to compile.
- A difference from Groovy that is kept on purpose is listed in
  `docs/decision-groovy-deviations.md`.

## Licence

Contributions are accepted under the [Apache License 2.0](LICENSE), the licence of the project.
By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md).
