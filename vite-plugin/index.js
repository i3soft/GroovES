import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import * as vite from 'vite'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const RUNTIME = 'virtual:grooves/'

// ---- the transpiler: one Java process for the life of this one, started by the first Groovy file ----

let transpiler

function startTranspiler() {
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java') : 'java'
  const child = spawn(java, ['-XX:TieredStopAtLevel=1', '-cp', join(HERE, 'lib', '*'), 'groovy.ui.GroovyMain', join(HERE, 'worker.groovy')], { windowsHide: true })
  const waiting = []   // it answers in the order it was asked
  let stderr = ''
  // Node stays alive for an answer it waits for, and exits otherwise; the worker ends with its input.
  const hold = on => [child, child.stdin, child.stdout, child.stderr].forEach(x => x[on ? 'ref' : 'unref']?.())
  const fail = why => {
    transpiler = undefined
    waiting.splice(0).forEach(w => w.reject(new Error(`GroovES could not run Java (${java}): ${why}\nIt needs Java 17 or later, on the PATH or in JAVA_HOME.`)))
  }
  child.on('error', e => fail(e.message))
  child.on('exit', code => fail(`it ended with code ${code}. ${stderr}`))
  child.stdin.on('error', () => {})   // 'exit' or 'error' tells why
  child.stderr.on('data', d => { stderr = (stderr + d).slice(-2000) })
  createInterface({ input: child.stdout }).on('line', line => {
    waiting.shift().resolve(JSON.parse(line))
    if (!waiting.length) hold(false)
  })
  return question => new Promise((resolve, reject) => {
    hold(true)
    waiting.push({ resolve, reject })
    child.stdin.write(JSON.stringify(question) + '\n')
  })
}

const ask = question => (transpiler ??= startTranspiler())(question)

// ---- reading the JavaScript that comes back ----

function walk(node, visit) {
  if (Array.isArray(node)) node.forEach(n => walk(n, visit))
  else if (node && typeof node === 'object') {
    if (node.type) visit(node)
    for (const key in node) walk(node[key], visit)
  }
}

const bound = target => target.type === 'ArrayPattern' ? target.elements.filter(Boolean).flatMap(bound) : target.type === 'Identifier' ? [target.name] : []

const isRequire = node => node?.type === 'CallExpression' && node.callee.name === 'require' &&
  node.arguments.length === 1 && typeof node.arguments[0].value === 'string'

/** The names a statement declares. One that only holds require('x') is not worth exporting. */
const declared = node => node.type === 'VariableDeclaration'
  ? node.declarations.filter(d => !isRequire(d.init)).flatMap(d => bound(d.id))
  : node.type === 'ClassDeclaration' || node.type === 'FunctionDeclaration' ? [node.id.name] : []

// ---- the scan for packages when the dev server starts, which takes every script in a .vue file for JavaScript ----

async function scanVue(file) {
  const source = await readFile(file, 'utf8')
  if (!/<script\b[^>]*\blang=["']?groovy\b/.test(source)) return null
  return [...source.matchAll(/\brequire\(\s*(['"])([^'"$]+)\1\s*\)/g)].map(m => `import ${JSON.stringify(m[2])}\n`).join('') + 'export default {}'
}

const scan = vite.rolldownVersion
  ? { rolldownOptions: { plugins: [{ name: 'grooves:scan', load: { filter: { id: /\.vue$/ }, handler: scanVue } }] } }
  : { esbuildOptions: { plugins: [{ name: 'grooves:scan', setup: build => build.onLoad({ filter: /\.vue$/ }, async ({ path }) => {
      const contents = await scanVue(path)
      return contents && { contents, loader: 'js', resolveDir: dirname(path) }
    }) }] } }

/** Vite plugin: import .groovy files, and use <script lang="groovy"> in .vue files. */
export default function grooves() {
  let runtimeNames
  const vueScripts = new Map()   // .vue file -> the Groovy last seen in it

  async function runtime(context) {
    const { js } = await ask({ runtime: 'd' })
    runtimeNames ??= context.parse(js).body.flatMap(declared)
    return js + `\nexport { ${runtimeNames.join(', ')} }`
  }

  return {
    name: 'grooves',
    enforce: 'pre',
    config: () => ({ optimizeDeps: scan }),

    resolveId: id => id.startsWith(RUNTIME) ? '\0' + id : null,

    async load(id) {
      if (!id.startsWith('\0' + RUNTIME)) return null
      const part = id.slice(RUNTIME.length + 1)
      const code = part === 'd' ? await runtime(this) : `import { D$ } from '${RUNTIME}d'\n` + (await ask({ runtime: part })).js
      return { code, map: { version: 3, sources: [], names: [], mappings: '' }, moduleSideEffects: part !== 'd' }
    },

    // The Vue plugin compares scripts as JavaScript and takes every Groovy one for unchanged.
    handleHotUpdate: {
      order: 'post',
      async handler({ file, read, server }) {
        if (!vueScripts.has(file) || (await read()).includes(vueScripts.get(file))) return
        server.ws.send({ type: 'full-reload' })
        return []
      }
    },

    async transform(source, id) {
      if (!id.endsWith('.groovy')) return null   // Todo.groovy, and Todo.vue?vue&type=script&lang.groovy
      const file = id.split('?')[0]
      if (id !== file) vueScripts.set(file, source)
      if (/[?&]setup\b/.test(id)) this.error('<script setup> cannot be Groovy. Use <script lang="groovy"> that ends with [setup: { props -> ... }]')
      const result = await ask({ name: file.split('/').pop(), source })
      if (!result.success) {
        const all = result.errors.join('\n'), first = /: \d+: (.+?) @ line (\d+), column (\d+)/s.exec(all)
        if (!first) this.error(all)
        const vueFile = id === file ? '' : await readFile(file, 'utf8')
        const above = vueFile.slice(0, Math.max(0, vueFile.indexOf(source))).split('\n').length - 1
        this.error({ message: first[1], loc: { file, line: +first[2] + above, column: +first[3] - 1 } })
      }
      result.warnings.forEach(w => this.warn(w))
      if (!runtimeNames) await runtime(this)

      let js = result.js, body
      try {
        body = this.parse(js).body
      } catch {
        js = js.replace(/^return (?![^]*^return )/m, 'export default ')   // a script may end with 'return x'
        body = this.parse(js).body
      }
      const own = body.flatMap(declared), last = body.at(-1), used = new Set(), modules = []
      walk(body, node => {
        if (node.type === 'Identifier') used.add(node.name)
        if (!isRequire(node)) return
        // The same length as before, so that the source map still fits.
        const name = `$r${modules.push(node.arguments[0].value) - 1}`
        js = js.slice(0, node.start) + name.padEnd(node.end - node.start) + js.slice(node.end)
      })

      // The default export is the last statement: its value, or what it declares. Everything goes
      // after the program, where the source map does not reach; imports are hoisted.
      const names = last ? declared(last) : []
      if (last?.type === 'ExpressionStatement') js = js.slice(0, last.start) + 'export default ' + js.slice(last.start)
      const tail = [
        `import { ${runtimeNames.filter(n => used.has(n) && !own.includes(n)).join(', ')} } from '${RUNTIME}d'`,
        ...result.parts.map(part => `import '${RUNTIME}${part}'`),
        ...modules.map((m, i) => `import * as $r${i} from ${JSON.stringify(m)}`),
        `export { ${[...own, ...names.slice(-1).map(n => `${n} as default`)].join(', ')} }`
      ]
      return { code: js + '\n' + tail.join('\n') + '\n', map: JSON.parse(result.map) }
    }
  }
}
