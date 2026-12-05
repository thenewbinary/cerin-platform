import { logError, logEvent } from '@/lib/observability'

import {
  createFlyBox,
  destroyFlyBox,
  flyBoxesAvailable,
  flyBoxState,
  pauseFlyBox,
  resumeFlyBox,
} from './box-fly'
import { isFlyDefaultProvider } from './box-fly-client'
import { flyBoxPausedBy } from './box-fly-state'
import {
  boxPausedBy,
  boxState,
  boxesAvailable,
  createBox,
  destroyBox,
  pauseBox,
  resumeBox,
} from './box-instabox'
import { AGENT_COMMAND } from './box-instabox-client'
import { tunnelBus } from './local-runtime/bus'
import { runtimePresenceStore } from './local-runtime/presence'
import { holderChannel } from './local-runtime/protocol'
import { getAgentDevice } from './store'

import type { BoxProvider } from './box-instabox'
import type { BoxState } from './box-instabox-state'
import type { HolderMessage } from './local-runtime/protocol'
import type { AgentDevice } from './store'

const HEAL_COOLDOWN_MS = 15_000
const lastHeal = new Map<string, number>()
const inFlightHeals = new Set<string>()

/** Which provider handles new deployment-hosted Boxes (team-bound instabox accounts stay on instabox). */
export function defaultBoxProvider(): 'fly' | 'instabox' {
  return isFlyDefaultProvider() ? 'fly' : 'instabox'
}

export function anyBoxesAvailable(): boolean {
  return flyBoxesAvailable() || boxesAvailable()
}

export const createManagedBox: BoxProvider['create'] = (userId, teamId, label, options) => {
  if (!options?.accountId && defaultBoxProvider() === 'fly') {
    return createFlyBox(userId, teamId, label, {
      vcpus: options?.vcpus,
      shared: options?.shared,
    })
  }

  return createBox(userId, teamId, label, options)
}

async function dropPausedBoxTunnel(userId: string, deviceId: string): Promise<void> {
  const current = await runtimePresenceStore()
    .get(userId, deviceId)
    .catch(() => null)

  if (!current) return
  await runtimePresenceStore()
    .clear(userId, deviceId, current.conn)
    .catch(() => {})
  await tunnelBus()
    .publish(
      holderChannel(userId, deviceId),
      JSON.stringify({
        t: 'supersede',
        conn: 'box-paused',
        previous: current.conn,
      } satisfies HolderMessage),
    )
    .catch(() => {})
}

export async function pauseManagedBox(userId: string, deviceId: string): Promise<AgentDevice> {
  lastHeal.delete(deviceId)
  const device = await getAgentDevice(userId, deviceId)
  const paused =
    device?.box?.provider === 'fly'
      ? await pauseFlyBox(userId, deviceId)
      : await pauseBox(userId, deviceId)

  await dropPausedBoxTunnel(userId, deviceId)

  return paused
}

export async function resumeManagedBox(
  userId: string,
  deviceId: string,
  command = AGENT_COMMAND,
): Promise<AgentDevice> {
  const device = await getAgentDevice(userId, deviceId)

  if (device?.box?.provider === 'fly') return resumeFlyBox(userId, deviceId)

  return resumeBox(userId, deviceId, command)
}

export async function destroyManagedBox(userId: string, deviceId: string): Promise<boolean> {
  const device = await getAgentDevice(userId, deviceId)

  if (device?.box?.provider === 'fly') return destroyFlyBox(userId, deviceId)

  return destroyBox(userId, deviceId)
}

export function managedBoxState(device: AgentDevice, online: boolean): Promise<BoxState | 'gone'> {
  if (device.box?.provider === 'fly') return flyBoxState(device, online)

  return boxState(device, online)
}

export function managedBoxPausedBy(device: AgentDevice): Promise<string | undefined> {
  if (device.box?.provider === 'fly') return flyBoxPausedBy(device)

  return boxPausedBy(device)
}

/**
 * A Box's tunnel closed: inspect provider state (Fly or Instabox) and log `agent.box.evicted`
 * if the host stopped or OOM-killed it unexpectedly. Intentional idle pauses are ignored.
 */
export async function noteManagedBoxEviction(
  userId: string,
  deviceId: string,
  getDevice: (userId: string, deviceId: string) => Promise<AgentDevice | null>,
): Promise<void> {
  const device = await getDevice(userId, deviceId).catch(() => null)
  const sandboxId = device?.box?.sandboxId

  if (!device || !sandboxId) return
  const trigger = await managedBoxPausedBy(device).catch(() => undefined)

  if (!trigger) return
  logEvent('warn', 'agent.box.evicted', {
    trigger,
    provider: device.box?.provider ?? 'instabox',
    machine_id: sandboxId,
    ...(device.box?.teamId ? { team_id: device.box.teamId } : {}),
    user_id: userId,
    device_id: deviceId,
  })
}

export function healManagedBox(userId: string, deviceId: string): void {
  const now = Date.now()

  if (inFlightHeals.has(deviceId) || now - (lastHeal.get(deviceId) ?? 0) < HEAL_COOLDOWN_MS) return
  inFlightHeals.add(deviceId)
  lastHeal.set(deviceId, now)
  void resumeManagedBox(userId, deviceId)
    .catch((error: unknown) => {
      // Never lock out retries for a full window when a transient Fly transition fails.
      lastHeal.delete(deviceId)
      logError('agent.box.heal_failed', error, { user_id: userId, device_id: deviceId })
    })
    .finally(() => {
      inFlightHeals.delete(deviceId)
    })
}
