/** Recheck distribution signatures on retained installers without signing credentials. */
import { execFileSync } from 'node:child_process'
import { open } from 'node:fs/promises'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DesktopRetainedManifest } from '@deepseek-ai/dsh-desktop-publisher/desktop-release-store.ts'
import type { DesktopPublishConfig } from '@deepseek-ai/dsh-desktop-publisher/desktop-publish-config.ts'
import { verifyMacOSDiskImage, verifyMacOSNotarizedApplication } from './verify-macos-signature.mjs'

/** Bytes an AppImage always starts with; the AppImage type-2 runtime identification. */
const APPIMAGE_MAGIC = Buffer.from([0x41, 0x49, 0x01])

/**
 * Verify Windows Authenticode or macOS DMG and archived app notarization on the original platform.
 * Linux releases carry no code signature, so its check confirms the AppImage artifact type.
 * @param directory Retained attempt whose file hashes were already checked.
 * @param manifest Validated inventory and packaging mode.
 * @param config Public expected signer configuration.
 * @returns Resolves after platform verification; extracted ZIP contents are removed on all exits.
 */
export async function verifyRetainedDesktopSignatures(
  directory: string, manifest: DesktopRetainedManifest, config: DesktopPublishConfig,
): Promise<void> {
  const { source } = manifest
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/KEY|SECRET|TOKEN|PASSWORD/iu.test(key)))
  const run = (command: string, args: string[]) => execFileSync(command, args, { env, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 })
  if (source.target === 'win-x64') {
    if (process.platform !== 'win32' || source.qualification !== 'signed' || !config.windows) throw new Error('desktop publish: signed Windows package and signer configuration required on Windows')
    const installer = manifest.files.find(file => file.name.endsWith('.exe'))
    if (!installer) throw new Error('desktop publish: installer missing')
    run('pwsh', ['-NoProfile', '-NonInteractive', '-File', join(import.meta.dirname, 'verify-published-windows.ps1'),
      '-Installer', join(directory, installer.name), '-Thumbprint', config.windows.certificateThumbprint])
    return
  }
  if (source.target === 'linux-x64') {
    if (process.platform !== 'linux' || source.qualification !== 'released') throw new Error('desktop publish: released Linux package required on Linux')
    const installer = manifest.files.find(file => file.name.endsWith('.AppImage'))
    if (!installer) throw new Error('desktop publish: installer missing')
    const handle = await open(join(directory, installer.name))
    try {
      const magic = Buffer.alloc(APPIMAGE_MAGIC.length)
      const read = await handle.read(magic, 0, magic.length, 0)
      if (read.bytesRead !== magic.length || !magic.equals(APPIMAGE_MAGIC)) {
        throw new Error('desktop publish: retained installer is not an AppImage')
      }
    } finally { await handle.close() }
    return
  }
  if (process.platform !== 'darwin' || source.qualification !== 'notarized' || !config.macOS) throw new Error('desktop publish: notarized package and signer configuration required on macOS')
  const dmg = manifest.files.find(file => file.name.endsWith('.dmg'))
  const zip = manifest.files.find(file => file.name.endsWith('.zip'))
  if (!dmg || !zip) throw new Error('desktop publish: DMG and ZIP are required')
  verifyMacOSDiskImage(join(directory, dmg.name), config.macOS)
  const zipPath = join(directory, zip.name)
  const listing = run('/usr/bin/unzip', ['-Z1', zipPath]).trim().split('\n')
  if (listing.some(name => name.startsWith('/') || name.includes('\\') || name.split('/').includes('..'))) throw new Error('desktop publish: unsafe ZIP path')
  const extracted = await mkdtemp(join(tmpdir(), 'desktop-publish-verify-'))
  try {
    run('/usr/bin/ditto', ['-x', '-k', zipPath, extracted])
    verifyMacOSNotarizedApplication(join(extracted, 'DeepSeek Harness.app'), config.macOS)
  } finally { await rm(extracted, { recursive: true, force: true }) }
}
