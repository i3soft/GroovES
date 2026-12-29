// dist/grooves-reverse.js: the converter and the comparison as one script for a page. package.json says which files a
// page gets instead of the ones for Node.

import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { build } from 'esbuild'

const { version } = JSON.parse(readFileSync(new URL('package.json', import.meta.url)))
const common = { absWorkingDir: import.meta.dirname, bundle: true, platform: 'browser', format: 'iife', target: 'es2022', legalComments: 'none', minifyWhitespace: true }

// The worker's code stays as written but for spaces: world.js is handed over as text, and names its classes on purpose.
const worker = await build({ ...common, entryPoints: ['realm.browser.js'], write: false, define: { LANGUAGE: JSON.stringify(vm.runInNewContext('Object.getOwnPropertyNames(globalThis)')) } })
await build({ ...common, entryPoints: ['browser.js'], minifyIdentifiers: true, minifySyntax: true, globalName: 'groovesReverse', outfile: 'dist/grooves-reverse.js', define: { WORKER: JSON.stringify(worker.outputFiles[0].text) },
  banner: { js: `/* grooves-reverse ${version}, https://github.com/i3soft/GroovES, Apache License 2.0. Built by reverse/build.js. It contains acorn:\n\n${readFileSync(new URL('node_modules/acorn/LICENSE', import.meta.url), 'utf8')}*/` } })
