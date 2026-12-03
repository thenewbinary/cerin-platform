import { describe, expect, test } from 'bun:test'

import { selectAgentCredentials } from './credential-prompt-selection'

import type { AgentCredentialOptions } from './types'

describe('selectAgentCredentials devices', () => {
  test('offers the model only the selected devices that are usable now', () => {
    const options = {
      devices: [
        { deviceId: 'm1', label: 'M1', platform: 'darwin', available: true },
        { deviceId: 'm5', label: 'M5', platform: 'darwin', available: false },
        { deviceId: 'pc', label: 'PC', platform: 'win32', available: true },
      ],
    } as AgentCredentialOptions

    expect(
      selectAgentCredentials({ deviceIds: ['m1', 'm5'] } as never, options).devices.map(
        (device) => device.deviceId,
      ),
    ).toEqual(['m1'])
  })

  test('selects personal and Composio business credentials by provider id', () => {
    const options = {
      devices: [],
      personalCredentials: [
        {
          id: 'composio:mercury_mcp',
          provider: 'composio:mercury_mcp',
          login: null,
          name: 'Mercury Mcp',
          accountCount: 1,
        },
        {
          id: 'gmail',
          provider: 'gmail',
          login: 'founder@cerin.ai',
          name: 'Gmail',
          accountCount: 1,
        },
      ],
    } as unknown as AgentCredentialOptions

    expect(
      selectAgentCredentials(
        { personalCredentialIds: ['composio:mercury_mcp'] } as never,
        options,
      ).personalCredentials.map((c) => c.provider),
    ).toEqual(['composio:mercury_mcp'])

    // Absent personalCredentialIds keeps native grants authorized by default
    // while requiring explicit selection for generic Composio providers.
    expect(
      selectAgentCredentials({} as never, options).personalCredentials.map((c) => c.provider),
    ).toEqual(['gmail'])

    // Explicit empty selection excludes all personal grants.
    expect(
      selectAgentCredentials({ personalCredentialIds: [] } as never, options).personalCredentials,
    ).toEqual([])
  })
})
