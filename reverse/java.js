// One Java process with GroovES in it, started by the first question. It ends when this process does.

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('.', import.meta.url))
let child, waiting = []

function start() {
  if (!existsSync(join(HERE, 'lib'))) throw new Error('GroovES is not built here yet: run `npm run jars` in reverse/')
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java') : 'java'
  child = spawn(java, ['-Xss8m', '-cp', join(HERE, 'lib', '*'), 'groovy.ui.GroovyMain', join(HERE, 'worker.groovy')], { windowsHide: true })
  let stderr = ''
  const fail = why => { child = undefined; waiting.splice(0).forEach(w => w.reject(new Error(`Could not run Java (${java}): ${why}`))) }
  child.on('error', e => fail(e.message))
  child.on('exit', code => fail(`it ended with code ${code}. ${stderr}`))
  child.stdin.on('error', () => {})
  child.stderr.on('data', d => { stderr = (stderr + d).slice(-2000) })
  createInterface({ input: child.stdout }).on('line', line => { waiting.shift().resolve(JSON.parse(line)); if (!waiting.length) hold(false) })
}

const hold = on => [child, child.stdin, child.stdout, child.stderr].forEach(x => x[on ? 'ref' : 'unref']?.())

export function ask(question) {
  if (!child) start()
  return new Promise((resolve, reject) => {
    hold(true)
    waiting.push({ resolve, reject })
    child.stdin.write(JSON.stringify(question) + '\n')
  })
}

export const transpile = source => ask({ source })
export const inspect = source => ask({ inspect: source })
export const runtime = async () => (await ask({ runtime: true })).js
