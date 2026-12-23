import assert from 'node:assert/strict'
import { it } from 'node:test'
import grooves from '../index.js'

it('says what is missing when there is no Java', async () => {
  process.env.JAVA_HOME = '/no/such/java'
  await assert.rejects(grooves().transform('1', 'a.groovy'), /could not run Java \(.*no.*such.*Java 17 or later/s)
})
