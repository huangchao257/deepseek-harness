/** Negative controls for the platform version gate. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { versionFailures, installedVersions } from './versions.mjs'

test('accepts only matching complete records for every platform', () => {
  const installed = installedVersions()
  assert.deepEqual(versionFailures({ windows: installed, macos: installed, linux: installed }, installed), [])
  assert.deepEqual(versionFailures({ windows: installed, macos: installed, linux: null }, installed), ['linux'])
  assert.deepEqual(versionFailures({}, installed), ['windows', 'macos', 'linux'])
  for (const name of Object.keys(installed)) {
    assert.deepEqual(versionFailures({ windows: { ...installed, [name]: '0.0.0' }, macos: installed, linux: installed }, installed), ['windows'])
    const missing = { ...installed }
    delete missing[name]
    assert.deepEqual(versionFailures({ windows: installed, macos: installed, linux: missing }, installed), ['linux'])
  }
  assert.deepEqual(versionFailures({ windows: { ...installed, obsolete: '1' }, macos: installed, linux: installed }, installed), ['windows'])
})
