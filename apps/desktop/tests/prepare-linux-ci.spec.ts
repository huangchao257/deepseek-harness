/** The Linux CI adapter validates its packaging selection and records the manual build version. */

import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it('rejects an invalid signed or unsigned packaging selection', async () => {
  const root = await linuxCiFixture()
  try {
    const result = runAdapter(root, { PACKAGE_UNSIGNED: 'maybe' })
    expect(result.error).toBeUndefined()
    expect(result.signal).toBeNull()
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Select signed or unsigned packaging')
    await expect(readFile(join(root, 'output'), 'utf8')).rejects.toHaveProperty('code', 'ENOENT')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('rejects a run without a machine preset', async () => {
  const root = await linuxCiFixture()
  try {
    const result = runAdapter(root, { DSH_PACKAGING_PRESET: undefined })
    expect(result.error).toBeUndefined()
    expect(result.signal).toBeNull()
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Select a machine preset')
    await expect(readFile(join(root, 'output'), 'utf8')).rejects.toHaveProperty('code', 'ENOENT')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('records the released installer version, worker count and masked Actions values', async () => {
  const root = await linuxCiFixture()
  try {
    const result = runAdapter(root, { GITHUB_TOKEN: 'gh-fixture-token' })
    expect(result.error).toBeUndefined()
    expect(result.signal).toBeNull()
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    const parsed: unknown = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
    const manifest = parsed as { version: string }
    expect(await readFile(join(root, 'output'), 'utf8')).toBe(`version=${manifest.version}\n`)
    expect(await readFile(join(root, 'summary'), 'utf8')).toContain('Linux x64 released installer')
    expect(await readFile(join(root, 'summary'), 'utf8')).toContain(`Version: ${manifest.version}`)
    // Machine-owned secrets are not automatically known to the Actions log masker.
    expect(result.stdout).toContain('::add-mask::gh-fixture-token')
    expect(result.stdout).toContain('Linux pack workers: 4')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

/** Create one isolated machine configuration directory with a valid test preset. */
async function linuxCiFixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'linux-ci-'))
  await mkdir(join(root, 'presets'))
  await writeFile(join(root, 'presets/test.env'), [
    'DSH_DESKTOP_APP_ID=com.example.fixture',
    'DSH_DESKTOP_AUTO_UPDATE_ENV=test',
    'DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN=https://policy.example.com',
    'DSH_DESKTOP_MANDATORY_UPDATE_CONFIG={"allowedAuthOrigins":["https://login.example.com"]}',
    'DOWNLOAD_TEST_ORIGIN=https://updates.example.com',
    'DOWNLOAD_TEST_RELEASE_ID=0123456789abcdef0123456789abcdef',
  ].join('\n'))
  return root
}

/** Run the CI adapter once against the fixture, overriding selected inputs. */
function runAdapter(root: string, overrides: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, [join(import.meta.dirname, '../scripts/prepare-linux-ci.mjs')], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PACKAGE_VERSION_MODE: 'follow-dsh',
      PACKAGE_UNSIGNED: 'false',
      DSH_PACKAGING_CONFIG_DIR: root,
      DSH_PACKAGING_PRESET: 'test',
      GITHUB_OUTPUT: join(root, 'output'),
      GITHUB_STEP_SUMMARY: join(root, 'summary'),
      ...overrides,
    },
  })
}
