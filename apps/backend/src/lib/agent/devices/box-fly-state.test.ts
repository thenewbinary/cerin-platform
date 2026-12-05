import { describe, expect, test } from 'bun:test'

import { flyBoxSize, startFlyMachine } from './box-fly-client'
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

  test('startFlyMachine retries transient 409/412 suspending conflicts and 1-vCPU boxes get 2 GB RAM', async () => {
    expect(flyBoxSize(1)).toEqual({ vcpus: 1, memMiB: 2048 })
    let calls = 0
    const fetchFn = (async () => {
      calls += 1

      return new Response('{}', { status: calls < 3 ? 409 : 200 })
    }) as unknown as typeof fetch

    await startFlyMachine(
      {
        apiUrl: 'https://api.machines.dev',
        apiToken: 'tok',
        appName: 'cerin-boxes',
        image: 'img',
        idlePauseMinutes: 20,
      },
      'm-1',
      fetchFn,
      1,
    )
    expect(calls).toBe(3)
  })
})
