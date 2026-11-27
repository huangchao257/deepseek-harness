/** Generated Linux command launchers hand CLI invocations to the running application. */

import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, expect, it, vi } from 'vitest'

const home = await mkdtemp(join(tmpdir(), 'dsh-launcher-'))
const directories: string[] = [home]
afterAll(async () => {
  await rm(home, { recursive: true, force: true, maxRetries: 5 })
})
afterEach(async () => {
  await Promise.all(directories.splice(1).map(path => rm(path, { recursive: true, force: true })))
  await rm(join(home, '.local'), { recursive: true, force: true })
})

vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:os')>()
  return { ...actual, homedir: () => home }
})

const { desktopCommandDestination, desktopCommandSupportDirectory, generateDesktopCommandLauncher, removeGeneratedDesktopCommandLauncher } = await import('../src/command-launcher.ts')

async function directory(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-launcher-case-'))
  directories.push(root)
  return root
}

/** Windows reports no executable bit through fs stat; only POSIX lanes can assert it. */
function expectExecutableLauncher(path: string): Promise<void> {
  if (process.platform === 'win32') return Promise.resolve()
  return stat(path).then((info) => { expect(info.mode & 0o111).toBeTruthy() })
}

it('derives the generated support directory and public destination from the user home', () => {
  expect(desktopCommandSupportDirectory()).toBe(join(home, '.local/share/deepseek-harness/cli'))
  expect(desktopCommandDestination()).toBe(join(home, '.local/bin/dsh'))
})

it('generates an AppImage launcher that hands the invocation to the application', async () => {
  const root = await directory()
  const appImage = join(root, 'deepseek-harness-1.0.0-linux-x64.AppImage')
  await writeFile(appImage, 'appimage fixture')
  const generated = await generateDesktopCommandLauncher(join(root, 'resources'), { APPIMAGE: appImage })
  expect(generated.directory).toBe(desktopCommandSupportDirectory())
  expect(generated.launcher).toBe(join(generated.directory, 'dsh'))
  const launcher = await readFile(generated.launcher, 'utf8')
  // The AppImage path is embedded as a quoted literal; the running application dispatches its own CLI entry.
  expect(launcher).toContain(`DSH_APP='${appImage}'`)
  expect(launcher).toContain('exec "$DSH_APP" --dsh-cli "$@"')
  expect(launcher).not.toContain('ELECTRON_RUN_AS_NODE')
  await expectExecutableLauncher(generated.launcher)
})

it('generates a deb launcher against the executable beside the install resources', async () => {
  const root = await directory()
  const app = join(root, 'opt', 'DeepSeek Harness')
  const resources = join(app, 'resources')
  await mkdir(resources, { recursive: true })
  await writeFile(join(app, 'deepseek-harness'), 'binary fixture', { mode: 0o755 })
  const generated = await generateDesktopCommandLauncher(resources, {})
  const launcher = await readFile(generated.launcher, 'utf8')
  expect(launcher).toContain(`DSH_APP='${join(app, 'deepseek-harness')}'`)
  expect(launcher).toContain('exec "$DSH_APP" --dsh-cli "$@"')
  await expectExecutableLauncher(generated.launcher)
})

it('regenerates an existing launcher over the previous install', async () => {
  const root = await directory()
  const original = join(root, 'original.AppImage')
  const moved = join(root, 'moved.AppImage')
  await writeFile(original, 'original fixture')
  await writeFile(moved, 'moved fixture')
  await generateDesktopCommandLauncher(join(root, 'resources'), { APPIMAGE: original })
  const generated = await generateDesktopCommandLauncher(join(root, 'resources'), { APPIMAGE: moved })
  expect(await readFile(generated.launcher, 'utf8')).toContain(`DSH_APP='${moved}'`)
})

it.each([
  ['relative', join('relative', 'app.AppImage')],
  ['missing', 'absent AppImage path placeholder'],
] as const)('rejects an unavailable AppImage identified by %s', async (kind, value) => {
  const root = await directory()
  const appImage = kind === 'missing' ? join(root, 'absent.AppImage') : value
  await expect(generateDesktopCommandLauncher(join(root, 'resources'), { APPIMAGE: appImage }))
    .rejects.toThrow('AppImage is unavailable')
})

it('rejects an AppImage path that carries a NUL byte', async () => {
  const root = await directory()
  await expect(generateDesktopCommandLauncher(join(root, 'resources'), { APPIMAGE: `${join(root, 'app.AppImage')}\0` }))
    .rejects.toThrow('AppImage is unavailable')
})

it('quotes an AppImage path containing a single quote or a newline as one shell word', async () => {
  const root = await directory()
  const newlineName = 'deep\nharness.AppImage'
  const quotedName = ['deep', "'s harness.AppImage"].join('')
  for (const name of [quotedName, newlineName]) {
    const appImage = join(root, name)
    await writeFile(appImage, 'appimage fixture')
    const generated = await generateDesktopCommandLauncher(join(root, 'resources'), { APPIMAGE: appImage })
    const launcher = await readFile(generated.launcher, 'utf8')
    // The assignment is one single-quoted word: embedded quotes use the '\'' escape and newlines stay literal.
    expect(launcher).toContain(`DSH_APP='${appImage.split("'").join("'\\''")}'`)
  }
})

it('rejects a deb layout without an executable application payload', async () => {
  const root = await directory()
  await expect(generateDesktopCommandLauncher(join(root, 'resources'), {}))
    .rejects.toThrow()
})

it('removes the generated launcher and its empty directory, tolerating races', async () => {
  const root = await directory()
  const appImage = join(root, 'app.AppImage')
  await writeFile(appImage, 'fixture')
  const generated = await generateDesktopCommandLauncher(join(root, 'resources'), { APPIMAGE: appImage })
  await removeGeneratedDesktopCommandLauncher(generated.launcher)
  await expect(stat(generated.launcher)).rejects.toMatchObject({ code: 'ENOENT' })
  await expect(stat(generated.directory)).rejects.toMatchObject({ code: 'ENOENT' })
  // Repeating the removal stays quiet, and a repopulated directory survives.
  await expect(removeGeneratedDesktopCommandLauncher(generated.launcher)).resolves.toBeUndefined()
  await mkdir(generated.directory, { recursive: true })
  await writeFile(generated.launcher, 'regenerated by a concurrent repair')
  await removeGeneratedDesktopCommandLauncher(generated.launcher)
  await expect(stat(generated.directory)).rejects.toMatchObject({ code: 'ENOENT' })
})
