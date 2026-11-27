import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import yaml from 'js-yaml'
import { expect, it } from 'vitest'

interface DispatchInput { type?: string; required?: boolean; default?: string; description?: string }

const workflow = yaml.load(readFileSync(resolve(import.meta.dirname, '../.github/workflows/linux-release.yml'), 'utf8')) as {
  on: Record<string, { tags?: string[]; inputs: Record<string, DispatchInput> }>
  permissions: Record<string, string>
  concurrency: { group: string; 'cancel-in-progress': boolean }
  jobs: Record<string, {
    'runs-on': string
    'timeout-minutes': number
    env: Record<string, string>
    steps: Array<{ id?: string; name?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown> }>
  }>
}

it('triggers on version tags and manual dispatch with a version input', () => {
  const push = workflow.on.push
  const dispatch = workflow.on.workflow_dispatch
  if (push === undefined || dispatch === undefined) throw new Error('linux-release.yml must define push and workflow_dispatch triggers')
  expect(push.tags).toEqual(['dsh-v[0-9]+.[0-9]+.[0-9]+*'])
  expect(dispatch.inputs.version?.required).toBe(true)
  expect(dispatch.inputs.update_channel).toMatchObject({ type: 'choice', default: 'nightly' })
})

it('packages with the GitHub update provider on a hosted Linux runner', () => {
  const job = workflow.jobs.release!
  expect(job['runs-on']).toBe('ubuntu-24.04')
  expect(workflow.permissions).toEqual({ contents: 'write' })
  expect(workflow.concurrency).toEqual({ group: 'linux-desktop-release', 'cancel-in-progress': false })
  expect(job.env.DSH_DESKTOP_UPDATE_PROVIDER).toBe('github')
  expect(job.env.DSH_DESKTOP_GITHUB_OWNER).toBe('${{ github.repository_owner }}')
  expect(job.env.DSH_DESKTOP_GITHUB_REPO).toBe('${{ github.event.repository.name }}')
  expect(job.env.DSH_DESKTOP_TARGET_PLATFORM).toBe('linux')
  expect(job.env.DSH_DESKTOP_TARGET_ARCH).toBe('x64')
})

it('collects the AppImage, deb, and channel yml as release assets', () => {
  const job = workflow.jobs.release!
  const assets = job.steps.find(step => step.id === 'assets')!
  expect(assets.run).toContain('-linux.yml')
  expect(assets.run).toContain('.AppImage')
  expect(assets.run).toContain('.deb')
  const release = job.steps.find(step => step.uses?.startsWith('softprops/action-gh-release'))!
  expect(release.with?.generate_release_notes).toBe(true)
})
