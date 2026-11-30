import { describe, expect, test } from 'bun:test'

import { intersectTriggerCredentialAccess } from '@/lib/agent/trigger-credential-access'
import { options } from '@/lib/test/credential-options-fixture'
import { useCredentialOptions } from '@/lib/test/doubles/credential-options'

useCredentialOptions({ getAgentCredentialOptions: () => Promise.resolve(options) })

const { defaultCredentialAccess, resolveTriggerCredentialAccess } =
  await import('./credential-access')

describe('resolveTriggerCredentialAccess', () => {
  test('defaults a Trigger to every credential the principal can use', async () => {
    const access = await resolveTriggerCredentialAccess('team-1', 'principal')

    expect(access.awsRoleIds).toEqual(['role-1'])
    expect(access.resendIntegrationIds).toEqual(['mail'])
    expect(access.githubInstallationIds).toEqual(['github'])
    // Offline or long-gone registrations are not defaulted in.
    expect(access.deviceIds).toEqual(['mac'])
    expect(access.updatedBy).toBe('principal')
  })

  test('the member’s own Personal Credentials follow the connector rule', async () => {
    const { allCredentialAccessFromOptions } = await import('./credential-access')
    const trigger = await resolveTriggerCredentialAccess('team-1', 'principal')
    const unset = allCredentialAccessFromOptions(options, 'principal')

    expect(trigger.personalCredentialIds).toEqual(['github', 'gmail', 'google-calendar'])
    // Unset, like githubInstallationIds: absent reaches every one.
    expect(unset.personalCredentialIds).toBeUndefined()
    expect(unset.githubInstallationIds).toBeUndefined()
  })

  test('a generic provider is included by All and preserved by a narrowed Trigger scope', async () => {
    options.personalCredentials.push({
      id: 'composio:quickbooks',
      provider: 'composio:quickbooks',
      login: null,
      name: 'QuickBooks',
      accountCount: 1,
    })

    try {
      const trigger = await resolveTriggerCredentialAccess('team-1', 'principal')

      expect(trigger.personalCredentialIds).toContain('composio:quickbooks')
      const narrowed = intersectTriggerCredentialAccess(
        { ...trigger, personalCredentialIds: ['composio:quickbooks'] },
        trigger,
      )

      expect(narrowed.personalCredentialIds).toEqual(['composio:quickbooks'])
    } finally {
      options.personalCredentials.pop()
    }
  })
})

test("a new Bot's default is All: everything its owner may use, and ones added later", async () => {
  const access = await defaultCredentialAccess('team-1', 'owner')

  expect(access.awsRoleIds).toEqual(['role-1'])
  expect(access.githubInstallationIds).toEqual(['github'])
  expect(access.personalCredentialIds).toEqual(['github', 'gmail', 'google-calendar'])
  expect(access.deviceIds).toEqual(['mac'])
  expect(access.resendIntegrationIds).toEqual(['mail'])
  expect(access).toMatchObject({ allCredentials: true, allDevices: true })
})

test('a member with only Personal Credentials still produces usable defaults', async () => {
  const { hasCredentialOptions } = await import('./credential-access')
  const original = structuredClone(options) as unknown as Record<string, unknown>
  const mutable = options as unknown as Record<string, unknown>

  try {
    for (const [key, value] of Object.entries(mutable)) {
      if (Array.isArray(value) && key !== 'personalCredentials') mutable[key] = []
    }
    expect(hasCredentialOptions(options)).toBe(true)
  } finally {
    for (const key of Object.keys(mutable)) delete mutable[key]
    Object.assign(mutable, original)
  }
})
