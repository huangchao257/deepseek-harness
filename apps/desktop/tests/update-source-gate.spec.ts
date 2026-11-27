/** The default update-source gate requires the packaged AppImage environment on Linux. */

import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest'
import type { AppUpdater } from 'electron-updater'

const isPackaged = vi.fn(() => false)
vi.mock('electron', () => ({ app: { get isPackaged() { return isPackaged() } } }))
vi.mock('electron-updater', () => ({
  default: { autoUpdater: {} },
  NsisUpdater: class extends Object {}, MacUpdater: class extends Object {}, AppImageUpdater: class extends Object {},
}))

const { DesktopUpdateCoordinator } = await import('../src/update-coordinator.ts')

const previousAppImage = process.env.APPIMAGE
const previousResourcesPath = process.resourcesPath

beforeEach(() => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
})

afterEach(() => {
  vi.restoreAllMocks()
  if (previousAppImage === undefined) delete process.env.APPIMAGE
  else process.env.APPIMAGE = previousAppImage
  Object.defineProperty(process, 'resourcesPath', { value: previousResourcesPath, configurable: true })
})

/** Prepare a resources directory carrying a packaged app-update.yml. */
async function fixture(): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-update-source-'))
  onTestFinished(() => rm(directory, { recursive: true, force: true }))
  await writeFile(join(directory, 'app-update.yml'), 'provider: generic\nurl: https://updates.example.com\nchannel: nightly\n')
  Object.defineProperty(process, 'resourcesPath', { value: directory, configurable: true })
}

type CheckResult = { updateInfo: { version: string }; isUpdateAvailable: boolean; cancellationToken: { cancel: () => void } }

/** Updater members the coordinator and the default gate read on a check-only path. */
interface FeedUpdater extends EventEmitter {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  channel: string
  allowDowngrade: boolean
  allowPrerelease: boolean
  checkForUpdates: () => Promise<CheckResult>
  downloadUpdate: () => Promise<string[]>
  quitAndInstall: () => void
}

/** A coordinator constructed with the default update-source gate and a controllable feed. */
function coordinator(feed: 'current' | 'none' = 'none'): InstanceType<typeof DesktopUpdateCoordinator> {
  const updater: FeedUpdater = Object.assign(new EventEmitter(), {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    channel: 'nightly',
    allowDowngrade: false,
    allowPrerelease: true,
    checkForUpdates: feed === 'none' ? async () => { throw new Error('unexpected check') } : async (): Promise<CheckResult> => ({
      updateInfo: { version: '1.0.0' }, isUpdateAvailable: false, cancellationToken: { cancel: () => {} },
    }),
    downloadUpdate: async () => ['unused'],
    quitAndInstall: () => {},
  })
  // The double satisfies the check-only surface; the coordinator parameter type receives it directly.
  return new DesktopUpdateCoordinator(state => state, async () => true, updater satisfies FeedUpdater as AppUpdater)
}

it('rejects an unpackaged application before reading any packaged source', async () => {
  await fixture()
  isPackaged.mockReturnValue(false)
  process.env.APPIMAGE = '/opt/applications/deepseek-harness.AppImage'
  await expect(coordinator('current').check()).resolves.toMatchObject({ phase: 'error', failedOperation: 'check' })
})

it('accepts a packaged AppImage application on Linux', async () => {
  await fixture()
  isPackaged.mockReturnValue(true)
  process.env.APPIMAGE = '/opt/applications/deepseek-harness.AppImage'
  await expect(coordinator('current').check()).resolves.toMatchObject({ phase: 'idle' })
})

it('rejects a packaged deb install without a running AppImage, and accepts it again off Linux', async () => {
  await fixture()
  isPackaged.mockReturnValue(true)
  delete process.env.APPIMAGE
  await expect(coordinator('current').check()).resolves.toMatchObject({ phase: 'error', failedOperation: 'check' })
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  await expect(coordinator('current').check()).resolves.toMatchObject({ phase: 'idle' })
})

it('rejects a packaged application without an update configuration', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-update-source-empty-'))
  onTestFinished(() => rm(directory, { recursive: true, force: true }))
  isPackaged.mockReturnValue(true)
  process.env.APPIMAGE = '/opt/applications/deepseek-harness.AppImage'
  Object.defineProperty(process, 'resourcesPath', { value: directory, configurable: true })
  await expect(coordinator('current').check()).resolves.toMatchObject({ phase: 'error', failedOperation: 'check' })
})
