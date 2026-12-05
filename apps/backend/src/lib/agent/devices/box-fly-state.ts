import { getFlyMachine, requireFlyBoxConfig } from './box-fly-client'

import type { FlyFetch } from './box-fly-client'
import type { AgentDevice } from './store'
import type { FlyBoxConfig } from '@/config/box'

export type FlyMachineEvent = {
  type?: string
  status?: string
  source?: string
  timestamp?: number
  request?: {
    exit_event?: {
      oom_killed?: boolean
      requested_stop?: boolean
      exit_code?: number
      signal?: number
    }
  }
}

/**
 * Extracts an unexpected eviction/crash trigger from a Fly Machine's most recent events,
 * mirroring Instabox's `lastPausedBy` (`memory_pressure`). Intentional idle suspensions
 * and user-requested stops return `undefined`.
 */
export function extractFlyEvictionTrigger(
  events: readonly FlyMachineEvent[] | undefined,
): string | undefined {
  const latest = events?.[0]

  if (!latest) return undefined
  if (
    latest.type === 'suspension' ||
    latest.status === 'suspended' ||
    latest.status === 'suspending'
  ) {
    return undefined
  }
  if (latest.type === 'exit') {
    const exit = latest.request?.exit_event

    if (!exit || exit.requested_stop) return undefined
    if (exit.oom_killed) return 'oom_killed'
    if (typeof exit.signal === 'number' && exit.signal > 0) return `signal_${String(exit.signal)}`
    if (typeof exit.exit_code === 'number' && exit.exit_code !== 0) {
      return `exit_code_${String(exit.exit_code)}`
    }

    return undefined
  }
  if (latest.type === 'stop' && latest.source === 'flyd') {
    const prev = events[1]
    const userRequested =
      prev?.source === 'user' && (prev.type === 'stop' || prev.status === 'stopping')

    return userRequested ? undefined : 'flyd_stop'
  }

  return undefined
}

/** For a disconnected Fly Box: why Fly stopped or evicted it on its own (e.g. `oom_killed`), else undefined. */
export async function flyBoxPausedBy(
  device: AgentDevice,
  fetchFn?: FlyFetch,
): Promise<string | undefined> {
  const box = device.box
  const machineId = box?.sandboxId

  if (box?.provider !== 'fly' || !machineId) return undefined
  try {
    const machine = await getFlyMachine(requireFlyBoxConfig(), machineId, fetchFn)

    return extractFlyEvictionTrigger(machine?.events)
  } catch {
    return undefined
  }
}

/**
 * A Fly Machine that was `stopped` or `created` (after an eviction, crash, or config update)
 * starts with a fresh ephemeral rootfs, so `device-credential.json` is gone and the original
 * one-time `CERIN_JOIN_TOKEN` is already redeemed. Refresh the join token in-place before
 * starting; `suspended` machines keep their snapshot + saved credential untouched.
 */
export async function refreshStoppedFlyMachineJoinToken(
  fly: FlyBoxConfig,
  machineId: string,
  issueToken: () => Promise<{ token: string }>,
  fetchFn: FlyFetch = fetch,
): Promise<boolean> {
  const machine = await getFlyMachine(fly, machineId, fetchFn).catch(() => null)

  if (!machine || (machine.state !== 'stopped' && machine.state !== 'created') || !machine.config) {
    return false
  }
  const { token } = await issueToken()
  const base = `${fly.apiUrl.replace(/\/$/, '')}/v1/apps/${encodeURIComponent(fly.appName)}/machines`
  const response = await fetchFn(`${base}/${encodeURIComponent(machineId)}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${fly.apiToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      skip_launch: true,
      config: {
        ...machine.config,
        env: { ...machine.config.env, CERIN_JOIN_TOKEN: token },
      },
    }),
    signal: AbortSignal.timeout(20_000),
  })

  return response.ok
}
