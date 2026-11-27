import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import yaml from 'js-yaml'
import { expect, it } from 'vitest'

it('presents common packaging fields in the same order with the same defaults', () => {
  const filenames = ['macos-package.yml', 'macos-intel-package.yml', 'windows-package.yml', 'linux-package.yml'] as const
  const workflows = filenames.map(name => ({
    name,
    inputs: (yaml.load(readFileSync(resolve(import.meta.dirname, '../.github/workflows', name), 'utf8')) as {
      on: { workflow_dispatch: { inputs: Record<string, Record<string, unknown>> } }
    }).on.workflow_dispatch.inputs,
  }))
  // Linux replaces the platform-specific signing and compression choices with its debug-only unsigned switch.
  const common = ['source_ref', 'preset', 'update_channel', 'version_mode', 'build_version', 'test_release_id']
  const reference = workflows[0]!.inputs
  for (const workflow of workflows) {
    expect(Object.keys(workflow.inputs).slice(0, common.length)).toEqual(common)
    for (const field of common) {
      const { description: _description, ...settings } = workflow.inputs[field]!
      const { description: _referenceDescription, ...expected } = reference[field]!
      expect(settings).toEqual(expected)
      // Descriptions name platform choices too; the shared fields stay byte-identical only among the first three.
      if (workflow.name !== 'linux-package.yml') expect(workflow.inputs[field]).toEqual(reference[field])
    }
  }
})
