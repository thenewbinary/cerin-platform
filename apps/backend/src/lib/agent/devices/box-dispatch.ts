import { config } from '@/config'
import { logError } from '@/lib/observability'

import {
  createFlyBox,
  destroyFlyBox,
  flyBoxesAvailable,
  flyBoxState,
  pauseFlyBox,
  resumeFlyBox,
} from './box-fly'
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
import { getAgentDevice } from './store'

import type { BoxProvider } from './box-instabox'
import type { BoxState } from './box-instabox-state'
import type { AgentDevice } from './store'

const lastHeal = new Map<string, number>()

/** Which provider handles new deployment-hosted Boxes (team-bound instabox accounts stay on instabox). */
export function defaultBoxProvider(): 'fly' | 'instabox' {
  if (config.box.defaultProvider === 'fly' && config.box.fly) return 'fly'
  if (config.box.defaultProvider === 'instabox' && config.box.instabox) return 'instabox'

  return config.box.fly ? 'fly' : 'instabox'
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

export async function pauseManagedBox(userId: string, deviceId: string): Promise<AgentDevice> {
  const device = await getAgentDevice(userId, deviceId)

  if (device?.box?.provider === 'fly') return pauseFlyBox(userId, deviceId)

  return pauseBox(userId, deviceId)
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
  if (device.box?.provider === 'fly') return Promise.resolve(undefined)

  return boxPausedBy(device)
}

export function healManagedBox(userId: string, deviceId: string): void {
  const now = Date.now()

  if (now - (lastHeal.get(deviceId) ?? 0) < 60_000) return
  lastHeal.set(deviceId, now)
  void resumeManagedBox(userId, deviceId).catch((error: unknown) => {
    logError('agent.box.heal_failed', error, { user_id: userId, device_id: deviceId })
  })
}
