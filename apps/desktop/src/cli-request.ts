/** Packaged CLI requests dispatched by the main process before any profile lifecycle begins. */

import { spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'

/** Argument the generated launcher passes to hand a CLI invocation to the running application. */
export const DESKTOP_CLI_REQUEST_ARG = '--dsh-cli'

/** Location of the packaged desktop-host CLI entry inside the application's ASAR archive. */
const PACKAGED_CLI_ENTRY = ['app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js'] as const

/** Exit offset the shell convention uses for deaths by signal. */
const SIGNAL_EXIT_BASE = 128

/** Termination-by-signal exit code used when the signal name carries no number. */
const DEFAULT_SIGNAL_EXIT = SIGNAL_EXIT_BASE + 15

/** Conventional exit status for one death-by-signal notification. */
function signalExit(signal: NodeJS.Signals): number {
  const number = Number(signal.replace(/^SIG/u, ''))
  return Number.isSafeInteger(number) && number > 0 ? SIGNAL_EXIT_BASE + number : DEFAULT_SIGNAL_EXIT
}

/** Injectable process spawner owning the CLI child. */
export type CliRequestSpawn = (
  command: string,
  args: readonly string[],
  options: { env: NodeJS.ProcessEnv; stdio: 'inherit' },
) => ChildProcess

/**
 * Read the CLI arguments of a packaged launcher request.
 * @param argv - Process arguments of an application instance.
 * @returns The arguments after the request marker, or undefined for an ordinary launch.
 */
export function cliRequestArguments(argv: readonly string[]): readonly string[] | undefined {
  const index = argv.indexOf(DESKTOP_CLI_REQUEST_ARG)
  return index === -1 ? undefined : argv.slice(index + 1)
}

/**
 * Dispatch one CLI request through the packaged node-mode CLI entry.
 * @param resourcesPath - Application resources directory of the running install.
 * @param execPath - Application executable of the running install.
 * @param environment - Process environment forwarded to the CLI.
 * @param args - User arguments for the CLI command.
 * @param spawnChild - Process spawner owning the child; default spawns the application executable.
 * @returns Resolves with the CLI exit status after the child process settles.
 */
export async function runDesktopCliRequest(
  resourcesPath: string,
  execPath: string,
  environment: NodeJS.ProcessEnv,
  args: readonly string[],
  spawnChild: CliRequestSpawn = spawn,
): Promise<number> {
  const entry = join(resourcesPath, ...PACKAGED_CLI_ENTRY)
  const child = spawnChild(execPath, ['--expose-internals', entry, ...args], {
    env: { ...environment, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'inherit',
  })
  return await new Promise<number>((resolve) => {
    child.once('error', () => { resolve(127) })
    // Signal deaths exit 143, the conventional termination status; named signals carry no distinguishing number here.
    child.once('close', (code, signal) => { resolve(code ?? (signal === null ? 1 : signalExit(signal))) })
  })
}
