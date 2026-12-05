import { getFlyMachine, requireFlyBoxConfig } from './box-fly-client'

import type { FlyFetch } from './box-fly-client'
import type { AgentDevice } from './store'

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
