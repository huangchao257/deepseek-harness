import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifyRetainedDesktopSignatures } from '../scripts/verify-retained-desktop.ts'
import type { DesktopRetainedManifest } from '@deepseek-ai/dsh-desktop-publisher/desktop-release-store.ts'
import type { DesktopPublishConfig } from '@deepseek-ai/dsh-desktop-publisher/desktop-publish-config.ts'

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })

const config: DesktopPublishConfig = {
  bucket: 'fixture-1250000000', origin: 'https://example.com', credentialsFile: '/absent-credentials.json',
}

async function fixture(bytes: Buffer, qualification: 'released' | 'unsigned' = 'released') {
  const directory = await mkdtemp(join(tmpdir(), 'verify-retained-desktop-'))
  roots.push(directory)
  const name = 'deepseek-harness-1.0.0-linux-x64.AppImage'
  await writeFile(join(directory, name), bytes)
  const manifest: DesktopRetainedManifest = { schemaVersion: 1, source: {
    repository: 'owner/repo', runId: '10', attempt: '2', commit: 'a'.repeat(40), workflowCommit: 'a'.repeat(40),
    sourceRef: 'master', channel: 'nightly', runnerName: 'runner', target: 'linux-x64', preset: 'test',
    productVersion: '1.0.0', version: '1.0.0', testReleaseId: null, qualification,
  }, files: [{ name, size: bytes.length, sha512: createHash('sha512').update(bytes).digest('base64') }] }
  return { directory, manifest }
}

// Linux releases carry no code signature, so the host check confirms the AppImage artifact type.
// The platform spy lets every CI lane verify the linux branch without a Linux host.
describe('retained linux signatures', () => {
  beforeEach(() => { vi.spyOn(process, 'platform', 'get').mockReturnValue('linux') })
  afterEach(() => { vi.restoreAllMocks() })

  it('accepts a released AppImage that starts with the type-2 runtime magic', async () => {
    const { directory, manifest } = await fixture(Buffer.concat([Buffer.from([0x41, 0x49, 0x01]), Buffer.from('appimage bytes')]))
    await expect(verifyRetainedDesktopSignatures(directory, manifest, config)).resolves.toBeUndefined()
  })

  it.each([
    ['changed magic', Buffer.concat([Buffer.from([0x41, 0x49, 0x02]), Buffer.from('appimage bytes')])],
    ['shorter than the magic', Buffer.from([0x41, 0x49])],
  ] as const)('rejects an installer that is not an AppImage: %s', async (_reason, bytes) => {
    const { directory, manifest } = await fixture(bytes)
    await expect(verifyRetainedDesktopSignatures(directory, manifest, config)).rejects.toThrow('not an AppImage')
  })

  it('rejects a debugging package qualified as unsigned', async () => {
    const { directory, manifest } = await fixture(Buffer.concat([Buffer.from([0x41, 0x49, 0x01]), Buffer.from('appimage bytes')]), 'unsigned')
    await expect(verifyRetainedDesktopSignatures(directory, manifest, config))
      .rejects.toThrow('released Linux package required on Linux')
  })

  it('rejects a manifest without an AppImage installer', async () => {
    const { directory, manifest } = await fixture(Buffer.concat([Buffer.from([0x41, 0x49, 0x01]), Buffer.from('appimage bytes')]))
    const withoutInstaller: DesktopRetainedManifest = { ...manifest,
      files: [{ name: 'deepseek-harness-1.0.0-linux-x64.deb', size: 4, sha512: manifest.files[0]!.sha512 }] }
    await expect(verifyRetainedDesktopSignatures(directory, withoutInstaller, config)).rejects.toThrow('installer missing')
  })

  it('still routes a linux manifest to the linux verifier off a Linux host', async () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin')
    const { directory, manifest } = await fixture(Buffer.concat([Buffer.from([0x41, 0x49, 0x01]), Buffer.from('appimage bytes')]))
    // The verifier selects branches by manifest target, so a linux build stays linux-qualified on any host.
    await expect(verifyRetainedDesktopSignatures(directory, manifest, config))
      .rejects.toThrow('released Linux package required on Linux')
  })
})
