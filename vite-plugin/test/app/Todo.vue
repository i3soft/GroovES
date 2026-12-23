<script lang="groovy">
def Vue = require('vue')
def dates = require('./dates.groovy')

[
    setup: { props ->
        def tasks = Vue.ref([[text: 'Write Groovy', done: true], [text: 'Ship it', done: false]])
        def open = Vue.computed({ tasks.value.findAll { !it.done } })
        def add = { text -> tasks.value << [text: text.capitalize(), done: false] }
        [tasks: tasks, open: open, add: add, due: dates.due(2026, 3, 5)]
    }
]
</script>

<template>
  <h2>{{ open.length }} of {{ tasks.length }} to do by {{ due }}</h2>
  <button @click="add('rest')">Add</button>
</template>
