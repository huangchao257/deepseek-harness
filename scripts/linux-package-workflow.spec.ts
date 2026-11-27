import { expectDesktopArchive } from './desktop-archive-workflow-test.ts'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import yaml from 'js-yaml'
import { expect, it } from 'vitest'

const workflow = yaml.load(readFileSync(resolve(import.meta.dirname, '../.github/workflows/linux-package.yml'), 'utf8')) as {
  on: Record<string, { inputs: Record<string, { type?: string; required?: boolean; default?: string | boolean; description?: string }> }>
  permissions: Record<string, string>
  concurrency: { group: string; 'cancel-in-progress': boolean }
  jobs: Record<string, {
    defaults?: { run: { shell: string } }
    'runs-on': string | string[]
    env: Record<string, string>
    steps: Array<{
      id?: string
      name?: string
      uses?: string
      run?: string
      if?: string
      'working-directory'?: string
      env?: Record<string, string>
      with?: Record<string, unknown>
    }>
  }>
}
const job = workflow.jobs.package!

it('routes manual packaging to the dedicated Linux runner with an explicit debug selection', () => {
  expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch'])
  expect(workflow.on.workflow_dispatch).toMatchObject({ inputs: { version_mode: { default: 'default', options: ['default', 'follow-dsh', 'build-number', 'manual'] } } })
  expect(workflow.jobs.package).not.toHaveProperty('name')
  expect(job['runs-on']).toBe('dsh-linux-package-trial')
  expect(job.defaults?.run.shell).toBe('bash')
  expect(JSON.stringify(job.env)).not.toContain('runner.')
  expect(job.steps.find(step => step.name === 'Configure persistent package caches')?.env?.DSH_DESKTOP_PACKAGE_CACHE_DIR)
    .toBe('${{ runner.tool_cache }}/dsh-desktop-package-cache')
  expect(workflow.concurrency).toEqual({ group: 'linux-desktop-package', 'cancel-in-progress': false })
  expect(workflow.permissions).toEqual({ contents: 'read' })
  expect(Object.keys(workflow.on.workflow_dispatch!.inputs).sort()).toEqual([
    'build_version', 'cache_namespace', 'preset', 'source_ref', 'test_release_id', 'unsigned', 'update_channel', 'version_mode',
  ])
  expect(workflow.on.workflow_dispatch!.inputs.unsigned).toMatchObject({ type: 'boolean', default: false, required: true })
  expect(workflow.on.workflow_dispatch!.inputs.build_version!.required).toBe(false)
  expect(workflow.on.workflow_dispatch!.inputs.source_ref!.default).toBe('master')
  expect(workflow.on.workflow_dispatch!.inputs.update_channel!.default).toBe('nightly')
  expect(job.env.PACKAGE_VERSION_MODE).toBe("${{ inputs.version_mode == 'follow-dsh' && 'product' || inputs.version_mode == 'build-number' && 'auto' || inputs.version_mode }}")
  expect(job.env.PACKAGE_SOURCE_REF).toBe('${{ inputs.source_ref }}')
  expect(job.env.DSH_DESKTOP_UPDATE_CHANNEL).toBe('${{ inputs.update_channel }}')
  expect(job.env.DSH_PACKAGING_PRESET).toBe('${{ inputs.preset }}')
  expect(job.env.PACKAGE_UNSIGNED).toBe("${{ inputs.unsigned && 'true' || 'false' }}")
  expect(job.env.DSH_DESKTOP_TARGET_PLATFORM).toBe('linux')
  expect(job.env.DSH_DESKTOP_TARGET_ARCH).toBe('x64')
  expect(job.steps.find(step => step.id === 'checkout')!.with).toMatchObject({ clean: true, 'persist-credentials': false, ref: '${{ inputs.source_ref }}' })
  expect(job.steps.find(step => step.uses?.startsWith('pnpm/action-setup@'))?.with?.dest)
    .toBe('${{ runner.temp }}/setup-pnpm-${{ github.run_id }}-${{ github.run_attempt }}')
})

it('validates before building and passes the same mode and version to checks and packaging', () => {
  const settings = job.steps.find(step => step.id === 'settings')!
  expect(settings.env).toEqual({ PACKAGE_BUILD_VERSION: '${{ inputs.build_version }}' })
  expect(settings.run).toBe('node apps/desktop/scripts/prepare-linux-ci.mjs')
  const commands = job.steps.filter(step => step.run?.includes('package:desktop:linux:x64'))
  expect(commands).toHaveLength(2)
  expect(commands[0]!.run).toContain('--check')
  for (const step of commands) {
    expect(step.env?.PACKAGE_VERSION).toBe('${{ steps.settings.outputs.version }}')
    expect(step.run).toContain('if [[ "$PACKAGE_UNSIGNED" = true ]]; then args+=(--unsigned); fi')
  }
  for (const step of job.steps) expect(step.run ?? '').not.toContain('${{ inputs.')
  expect(job.steps.indexOf(settings)).toBeLessThan(job.steps.indexOf(commands[0]!))
  expect(job.steps.some(step => step.run?.includes('.env.linux'))).not.toBe(true)
  expect(job.steps.find(step => step.name === 'Check original machine archival route')!.run)
    .toBe('node --import tsx apps/desktop/scripts/retain-desktop-ci.ts --check-runner')
})

it('retains failure diagnostics and uploads only the selected successful installer', () => {
  const uploads = job.steps.filter(step => step.uses?.startsWith('actions/upload-artifact@'))
  expect(uploads).toHaveLength(1)
  const archive = workflow.jobs['upload-artifact']!
  const archival = expectDesktopArchive(archive, 1)
  expect(uploads[0]!.if).toBe("always() && steps.checkout.outcome == 'success'")
  expect(uploads[0]!.with).toMatchObject({
    path: 'apps/desktop/.desktop-build/packaging-runs/',
    'include-hidden-files': true,
  })
  expect(archive.env.DESKTOP_ARCHIVE_NAME).toBe("linux-x64-${{ inputs.unsigned && 'unsigned' || 'released' }}-${{ needs.package.outputs.version }}-${{ github.run_id }}-${{ needs.package.outputs.attempt }}.zip")
  expect(archival[0]!.with).toMatchObject({ path: '${{ steps.archive.outputs.path }}', 'if-no-files-found': 'error', archive: false, overwrite: true, name: '${{ env.DESKTOP_ARCHIVE_NAME }}' })
})

it('archives with the shell and persistent packaging store of the packaging job', () => {
  const archive = workflow.jobs['upload-artifact']!
  expect(archive.defaults?.run.shell).toBe('bash')
  expect(archive.steps.find(step => step.name === 'Configure persistent package caches')?.run)
    .toBe(job.steps.find(step => step.name === 'Configure persistent package caches')?.run)
})
