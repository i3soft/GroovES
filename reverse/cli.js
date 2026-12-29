#!/usr/bin/env node
// grooves-reverse <file or directory>... [--out <directory>] [--exact]

import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { reverse } from './index.js'
import { library } from './library.js'
import { report } from './report.js'

const given = process.argv.slice(2), exact = given.includes('--exact'), args = given.filter(a => a !== '--exact'), at = args.indexOf('--out'), out = at < 0 ? null : args.splice(at, 2)[1]
if (!args.length || (at >= 0 && !out)) {
  console.error(`Turns the JavaScript in @GsNative methods back into Groovy, and compares what both do.

  grooves-reverse <file or directory>... [--out <directory>] [--exact]

It prints a report. With --out it also writes the converted files and report.md there.
The files it reads are never changed. From a directory it takes .groovy, .grooscript and .vue files.
The Groovy is short, and written out where a run shows that the short spelling does something else.
--exact writes every spot out: longer, and right for any value.
A .js or .mjs file is a library: it becomes a class whose make() returns what the module exports.`)
  process.exit(2)
}

const find = path => statSync(path).isDirectory() ? readdirSync(path).sort().flatMap(f => f === 'node_modules' || f.startsWith('.') ? [] : find(join(path, f)))
  : /\.(groovy|grooscript|vue)$/.test(path) || args.includes(path) ? [path] : []
const className = path => basename(path).replace(/\.m?js$/, '').replace(/(?:^|\W+)(\w)/g, (_, c) => c.toUpperCase())
const results = []
let failed = 0
for (const arg of args) for (const path of find(arg)) {
  const isLibrary = /\.m?js$/.test(path), file = statSync(arg).isDirectory() ? relative(arg, path) : basename(path).replace(/\.m?js$/, '.groovy')
  let text = readFileSync(path, 'utf8')
  const windows = text.includes('\r\n')
  if (windows) text = text.replace(/\r\n/g, '\n')
  try {
    if (isLibrary) text = library(text, className(path))
    if (!text.includes('@GsNative')) continue
    const result = await reverse(text, { vue: path.endsWith('.vue'), exact })
    results.push({ file, methods: result.methods })
    console.error(`${file}: ${result.methods.filter(m => m.status !== 'native').length} of ${result.methods.length}`)
    if (out) { mkdirSync(dirname(join(out, file)), { recursive: true }); writeFileSync(join(out, file), windows ? result.text.replace(/\n/g, '\r\n') : result.text) }
  } catch (e) { failed++; console.error(`${file}: ${e.message}`) }
}
const text = report(results)
if (out) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, 'report.md'), text) } else console.log(text)
process.exit(failed ? 1 : 0)
