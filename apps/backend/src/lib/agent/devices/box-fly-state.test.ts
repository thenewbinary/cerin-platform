import { describe, expect, test } from 'bun:test'

import { extractFlyEvictionTrigger } from './box-fly-state'

describe('extractFlyEvictionTrigger', () => {
  test('ignores intentional idle suspension and user-requested stops', () => {
    expect(
      extractFlyEvictionTrigger([
        { type: 'suspension', status: 'suspended', source: 'flyd' },
        { type: 'suspension', status: 'suspending', source: 'user' },
      ]),
    ).toBeUndefined()

    expect(
      extractFlyEvictionTrigger([
        { type: 'exit', status: 'stopped', request: { exit_event: { requested_stop: true, exit_code: 143 } } },
      ]),
    ).toBeUndefined()

    expect(
      extractFlyEvictionTrigger([
        { type: 'stop', status: 'stopped', source: 'flyd' },
        { type: 'stop', status: 'stopping', source: 'user' },
      ]),
    ).toBeUndefined()
  })

  test('detects OOM kills, non-zero crash exits, and unexpected flyd stops', () => {
    expect(
      extractFlyEvictionTrigger([
        {
          type: 'exit',
          status: 'stopped',
          request: { exit_event: { oom_killed: true, requested_stop: false, exit_code: 137 } },
        },
      ]),
    ).toBe('oom_killed')

    expect(
      extractFlyEvictionTrigger([
        {
          type: 'exit',
          status: 'stopped',
          request: { exit_event: { oom_killed: false, requested_stop: false, signal: 9 } },
        },
      ]),
    ).toBe('signal_9')

    expect(
      extractFlyEvictionTrigger([
        {
          type: 'exit',
          status: 'stopped',
          request: { exit_event: { oom_killed: false, requested_stop: false, exit_code: 1 } },
        },
      ]),
    ).toBe('exit_code_1')

    expect(
      extractFlyEvictionTrigger([
        { type: 'stop', status: 'stopped', source: 'flyd' },
        { type: 'start', status: 'started', source: 'flyd' },
      ]),
    ).toBe('flyd_stop')
  })
})
