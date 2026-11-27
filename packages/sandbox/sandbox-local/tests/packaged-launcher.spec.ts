import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { unpackedLauncherPath } from '../src/index.ts'

/**
 * A packaged Electron app unpacks the extensionless Landlock launcher beside
 * `app.asar`, but module resolution still reports the archived path. The OS
 * cannot execute that path (ENOTDIR), so the sandbox must spawn the unpacked
 * sibling — otherwise the Linux fallback backend silently probes `unusable`.
 */

const roots: string[] = []

afterEach(() => {
  roots.splice(0)
})

/** Create a fixture package root with an archive and an optional unpacked copy. */
function fixture(withUnpackedSibling: boolean): { archived: string; unpacked: string } {
  const root = mkdtempSync(join(tmpdir(), 'dsh-launcher-unpacked-'))
  roots.push(root)
  const archived = join(root, 'resources', 'app.asar', 'dsh', 'node_modules',
    '@deepseek-ai', 'node-addon-system-linux-x64', 'bin', 'landlock-run')
  const unpacked = archived.replace('.asar', '.asar.unpacked')
  mkdirSync(join(root, 'resources', 'app.asar.unpacked', 'dsh', 'node_modules',
    '@deepseek-ai', 'node-addon-system-linux-x64', 'bin'), { recursive: true })
  if (withUnpackedSibling) writeFileSync(unpacked, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  return { archived, unpacked }
}

it('returns the unpacked sibling that the sandbox can execute', () => {
  const { archived, unpacked } = fixture(true)
  expect(unpackedLauncherPath(archived)).toBe(unpacked)
})

it('keeps the archived path when no unpacked sibling exists, so the backend fails closed', () => {
  const { archived } = fixture(false)
  expect(unpackedLauncherPath(archived)).toBe(archived)
})

it('leaves a source-checkout or plain-install path unchanged', () => {
  const resolved = join(tmpdir(), 'dsh-plain-install', 'node_modules',
    '@deepseek-ai', 'node-addon-system-linux-x64', 'bin', 'landlock-run')
  expect(unpackedLauncherPath(resolved)).toBe(resolved)
})
