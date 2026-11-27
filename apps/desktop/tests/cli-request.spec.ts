/** CLI request dispatch resolves the packaged entry and settles the child exit status. */

import { spawn } from 'node:child_process'
import { describe, expect, it, vi } from 'vitest'
import { cliRequestArguments, runDesktopCliRequest, type CliRequestSpawn } from '../src/cli-request.ts'

describe('cli request arguments', () => {
  it('reads the arguments after the marker', () => {
    expect(cliRequestArguments(['/app/deepseek-harness', '--dsh-cli'])).toEqual([])
    expect(cliRequestArguments(['/app/deepseek-harness', '--dsh-cli', '--version'])).toEqual(['--version'])
    expect(cliRequestArguments(['/app/deepseek-harness', '--dsh-cli', 'run', 'task'])).toEqual(['run', 'task'])
  })

  it.each([['/app/deepseek-harness'], ['/app/deepseek-harness', '--version'], ['/app/deepseek-harness', 'dsh://open']] as const)
  ('treats %j as an ordinary launch', (...argv: string[]) => {
    expect(cliRequestArguments(argv)).toBeUndefined()
  })
})

describe('cli request dispatch', () => {
  const resources = '/opt/DeepSeek Harness/resources'
  const execPath = '/opt/DeepSeek Harness/deepseek-harness'
  const environment = { PATH: '/usr/bin' }

  it('spawns the application executable in node mode against the packaged CLI entry', async () => {
    const spawnChild = vi.fn<CliRequestSpawn>(() => spawn(process.execPath, ['-e', 'process.exit(0)']))
    await expect(runDesktopCliRequest(resources, execPath, environment, ['--version'], spawnChild)).resolves.toBe(0)
    expect(spawnChild).toHaveBeenCalledExactlyOnceWith(execPath,
      ['--expose-internals', `${resources}/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js`, '--version'],
      { env: { PATH: '/usr/bin', ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit' })
  })

  it('settles the child exit code and reports a signal death or a missing executable', async () => {
    await expect(runDesktopCliRequest(resources, execPath, environment, [], () => spawn(process.execPath, ['-e', 'process.exit(3)'])))
      .resolves.toBe(3)
    await expect(runDesktopCliRequest(resources, execPath, environment, [], () => spawn(process.execPath, ['-e', 'process.kill(process.pid, "SIGTERM")'])))
      .resolves.toBe(143)
    await expect(runDesktopCliRequest(resources, execPath, environment, [], () => spawn('dsh-cli-absent-command')))
      .resolves.toBe(127)
  })
})
