# vite-plugin-grooves

Write Vue and React screens, or any browser module, in Groovy. A [Vite](https://vite.dev) plugin for
[GroovES](https://github.com/i3soft/GroovES), the Groovy to JavaScript transpiler.

```
npm install -D vite-plugin-grooves
```

```js
// vite.config.js
import vue from '@vitejs/plugin-vue'
import grooves from 'vite-plugin-grooves'

export default { plugins: [grooves(), vue()] }
```

It works with Vite 5 and later, and needs Node 20 and Java 17 or later, on the `PATH` or in `JAVA_HOME`, on the
machine that builds. The browser needs neither, and GroovES and Groovy come with the package.

## Vue

```vue
<script lang="groovy">
def Vue = require('vue')

[
    props: [title: String],
    setup: { props ->
        def tasks = Vue.ref([[text: 'Write Groovy', done: true], [text: 'Ship it', done: false]])
        def open = Vue.computed({ tasks.value.findAll { !it.done } })
        def add = { text -> tasks.value << [text: text.capitalize(), done: false] }
        [tasks: tasks, open: open, add: add]
    }
]
</script>

<template>
  <h2>{{ title }}: {{ open.length }} of {{ tasks.length }} to do</h2>
  <button @click="add('rest')">Add</button>
</template>
```

`<script setup>` cannot be Groovy: write the component as a map with a `setup` closure, as above.

## React

```groovy
// Order.groovy
def React = require('react')
def h = React.&createElement
def prices = [Espresso: 25, Croissant: 28]

def order = { props ->
    def (cart, setCart) = React.useState([])
    h('div', null,
        h('h2', null, "Total: ${cart.sum { prices[it] } ?: 0}"),
        prices.collect { name, price ->
            h('button', [key: name, onClick: { setCart { it + name } }], "${name} ${price}")
        })
}
```

```js
import Order, { prices } from './Order.groovy'
```

There is no JSX in Groovy: `h` is `React.createElement`.

## Modules

- **In:** `require('vue')` is the whole module, `require('./Money.groovy').default` its default export and
  `require('./dates.groovy').due` a named one. Give it a plain string. It becomes an `import`, so it always runs first.
- **Out:** the last statement is the default export: its value, or what it declares. Every class, method and variable at
  the top level is a named export.
- The `D$` runtime is one module that all Groovy files share, about 32 KB gzipped, more with dates or streams.
- A mistake in the Groovy shows in Vite's overlay on the Groovy line, and source maps lead back to the Groovy file.
- Vue templates update in place. A change to a component's Groovy reloads the page, and so does one to a React component.
- In TypeScript, add `/// <reference types="vite-plugin-grooves/client" />` for `import x from './x.groovy'`.

What Groovy you can write is in [llms.txt](https://github.com/i3soft/GroovES/blob/main/llms.txt), on one page.

## Work on the plugin

```
npm install
npm run jars    # GroovES from this repository, and Groovy
npm test
```

Apache License 2.0
