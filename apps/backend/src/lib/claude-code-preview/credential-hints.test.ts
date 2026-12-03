import { describe, expect, test } from 'bun:test'

import { personalCredentialDetails } from './credential-hints'

describe('personalCredentialDetails', () => {
  test.each(['github', 'gmail'] as const)(
    'the %s hint names the connectionId to pass',
    (provider) => {
      const { hint } = personalCredentialDetails({ id: 'conn-1', provider, login: 'me' })

      expect(hint).toContain('connectionId is conn-1')
    },
  )

  test('Composio personal connectors point to the composio proxy and skill, never google-workspace or /token', () => {
    const details = personalCredentialDetails({
      id: 'composio:mercury_mcp',
      provider: 'composio:mercury_mcp',
      login: null,
    })

    expect('credentialPath' in details).toBe(false)
    expect(details.usage).toContain('/composio/tools?providerId=composio%3Amercury_mcp')
    expect(details.usage).toContain('/composio/execute')
    expect(details.hint).toContain('skills/composio/SKILL.md')
    expect(details.hint).toContain('skills/composio/scripts/tools.sh $TEAM composio:mercury_mcp')
    expect(details.hint).not.toContain('COMPOSIO_CONNECTION_ID=composio:mercury_mcp')
    expect(details.hint).not.toContain('google-workspace')
  })
})
