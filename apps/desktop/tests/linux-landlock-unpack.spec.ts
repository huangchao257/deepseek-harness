import { lstat, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { getFileMatchers } from 'app-builder-lib/out/fileMatcher.js'
import type { Configuration } from 'app-builder-lib'
import { afterEach, expect, it } from 'vitest'
import { createElectronBuilderConfig } from '../scripts/electron-builder-config.mjs'

/**
 * The Linux sandbox chain is bwrap then Landlock. Ubuntu 24.04 restricts
 * unprivileged user namespaces by default, so bwrap's probe fails on a stock
 * host and the Landlock launcher is what actually confines commands.
 *
 * `landlock-run` has no file extension, so the extension-based unpack rules
 * leave it inside `app.asar`; the OS cannot `execve` a path inside the archive
 * (ENOTDIR), and the probe then reports `unusable` — silently removing the last
 * backend and failing every workspace-write command with SANDBOX_UNAVAILABLE.
 * These cases pin the launcher to the unpacked tree.
 */

const roots: string[] = []

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

/** Build the shipping config for an unsigned Linux x64 package. */
function linuxConfig() {
  return createElectronBuilderConfig({
    DSH_DESKTOP_APP_ID: 'com.deepseek.dsh',
    DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN: 'https://policy.example.com',
    DSH_DESKTOP_MANDATORY_UPDATE_CONFIG: JSON.stringify({ allowedAuthOrigins: ['https://login.example.com'] }),
    DSH_DESKTOP_TARGET_PLATFORM: 'linux',
    DSH_DESKTOP_TARGET_ARCH: 'x64',
    DSH_DESKTOP_UNSIGNED: '1',
  }, 'linux', 'x64')
}

/** Apply the config's own asarUnpack rules to one fixture path. */
async function unpackedByShippingRules(file: string): Promise<boolean> {
  const root = await mkdtemp(join(tmpdir(), 'linux-landlock-unpack-'))
  roots.push(root)
  const appDir = join(root, 'app')
  const resources = join(root, 'resources')
  await mkdir(resources, { recursive: true })
  const written = join(root, 'payload', file)
  await mkdir(dirname(written), { recursive: true })
  await writeFile(written, 'fixture')
  const matchers = getFileMatchers({ asarUnpack: [...linuxConfig().asarUnpack] } satisfies Configuration, 'asarUnpack', join(resources, 'app'), {
    defaultSrc: appDir,
    globalOutDir: root,
    customBuildOptions: {},
    macroExpander: value => value.replaceAll('${arch}', 'x64'),
  })!
  const filter = matchers[0]!.createFilter()
  return filter(written, await lstat(written))
}

it('unpacks the Landlock launcher that confines Linux commands when bwrap is blocked', async () => {
  await expect(unpackedByShippingRules(
    'node_modules/@deepseek-ai/node-addon-system-linux-x64/bin/landlock-run',
  )).resolves.toBe(true)
})

it('still unpacks the native module shipped beside the launcher', async () => {
  await expect(unpackedByShippingRules(
    'node_modules/@deepseek-ai/node-addon-system-linux-x64/bin/glibc/system.node',
  )).resolves.toBe(true)
})

it('keeps the neighbouring non-executable inside the archive', async () => {
  await expect(unpackedByShippingRules(
    'node_modules/@deepseek-ai/node-addon-system-linux-x64/bin/landlock-run.txt',
  )).resolves.toBe(false)
})
