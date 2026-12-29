# grooves-reverse

Turns the JavaScript in `@GsNative` methods back into Groovy that [GroovES](../README.md) transpiles to the same logic, and
runs both versions to show that they do the same. It also turns a JavaScript library into a Groovy class.

```
npm install && npm run jars
node cli.js src/main/groovy --out converted
```

It needs Node 20 and Java 17 or later. The files it reads are never changed: the converted ones and `report.md` go to the
`--out` directory. The same input gives the same output.

```groovy
@GsNative
static label(user, tags) {/*
    var name = (user && user.name) || 'nobody';
    if (/^\d+$/.test(name)) return null;
    var shown = tags.filter(function (t) { return t && t !== 'draft'; }).map(function (t) { return t.toUpperCase(); });
    return name.replace(/\s+/g, ' ') + ': ' + shown.join(', ');
*/}
```

becomes

```groovy
static label(user, tags) {
    def name = user?.name ?: 'nobody'
    if (name =~ /^\d+$/) return null
    def shown = tags.filter { t -> t && t !== 'draft' }.map { t -> t.toUpperCase() }
    return name.replaceAll(/\s+/, ' ') + ': ' + shown.join(', ')
}
```

## What the report says

| Result | Meaning |
|---|---|
| same | Both versions did the same in every run |
| same except | They did, apart from the listed differences below |
| left native | There is no Groovy form, or a run differed. The method stays as it was, and the first difference is shown |

The listed differences are what GroovES does with any Groovy ([why](../docs/decision-groovy-deviations.md)):

- a missing value is `null` where JavaScript has `undefined`
- decimal numbers can differ after about 15 digits
- JavaScript throws when a member of `null` is used, and Groovy carries on. Where the method catches that error and a
  run shows that it matters, the Groovy throws one too
- the words of such an error, where the method shows them

"Statements reached" counts the statements of the original that ran at least once. What was never reached was not compared.

## Short and exact

Groovy that reads like the JavaScript can mean something else for some values: an empty list is false in Groovy and true in
JavaScript. Such a spot is written the short way, `if (list)`. Where a run shows that it then does something else, that spot
alone is written out, `if (list != null)` or `if (Boolean(list))`.

The report lists for each method what its short spots take for granted, such as "not an empty list or map, nor NaN: `list`".
Read that list for a method that is called with unusual values. `--exact` writes every spot out: longer, and right for any value.

An expression with no Groovy form stays JavaScript in `nativeJs('...')`.

## Libraries

```
node cli.js node_modules/mitt/dist/mitt.mjs --out converted
```

A `.js` or `.mjs` module becomes a class whose `make()` returns what the module exports: `def mitt = Mitt.make()`. It has to
be one file, without imports. The report shows how much of it the comparison reached; run the library's own tests as well. A
library that takes any value from anyone is what `--exact` is for.

## In a page

`npm run build` makes `dist/grooves-reverse.js`, the same converter and comparison for a browser, for an editor with a
button that converts the open file:

```js
groovesReverse.useServer(question => fetch('/ask', { method: 'POST', body: JSON.stringify(question) }).then(r => r.json()))
const { methods, textWith } = await groovesReverse.reverse(text, { vue: false, onMethod: (method, count) => {} })
textWith(method => method.status === 'same')   // the file with only these converted
```

The server answers what [`worker.groovy`](worker.groovy) answers: it parses and transpiles, and runs nothing. Each entry of
`methods` has the JavaScript as `was` and the Groovy as `is`. The methods are run in a sandboxed frame without an address and
without a network, so somebody else's code reaches neither the page nor its session.

## What it does not see

- The browser is a stand-in that answers every call and writes it down, not a real one.
- Methods are compared one at a time. The other methods of the class are stand-ins too.
- Groovy reads `list.name` from every element of a list. A value the method treats as an object is not tried as a list.
- `o.x` in the output calls `getX()` where the object has one, and `o.x = v` calls `setX()`.
- Two methods of one name in a class stay native.
