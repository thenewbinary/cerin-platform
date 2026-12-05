import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import {
  createFlyMachine,
  destroyFlyMachine,
  flyBoxSize,
  getFlyMachine,
  listFlyMachines,
  mapFlyState,
  requireFlyBoxConfig,
  startFlyMachine,
  suspendFlyMachine,
} from './box-fly-client'
import { prepareFlyMachineForResume, waitForFlyMachineState } from './box-fly-state'
import { assertFreeAllowance } from './box-free'
import { boxBackendUrl, requireBackendUrl } from './box-instabox-client'
import { teamVcpuLimit, withTeamStartLease } from './box-instabox-limit'
import { boxUpdatingSince, clearBoxUpdateStarted } from './box-updating'
import { noteBoxUsage } from './box-usage-history'
import { assertWithinLimit, runningVcpus } from './box-vcpu'
import { deleteDeviceJoinTokens, issueDeviceJoinToken } from './join-tokens'
import {
  deleteAgentDevice,
  getAgentDevice,
  insertBoxAgentDevice,
  setAgentDeviceBoxSandbox,
  teamOrderingVcpus,
} from './store'

import type { FlyFetch } from './box-fly-client'
import type { BoxState } from './box-instabox-state'
import type { AgentDevice, AgentDeviceBox } from './store'

const JOIN_TOKEN_TTL_SEC = 60 * 60
const STATE_CACHE_MS = 5_000

const stateReads = new Map<string, { at: number; read: Promise<BoxState | 'gone'> }>()

type FlyBoxDevice = AgentDevice & { box: AgentDeviceBox }

export type FlyBoxDeps = Partial<typeof defaultDeps>

const defaultDeps = {
  fetchFn: fetch as FlyFetch,
  requireUrl: requireBackendUrl,
  insertDevice: insertBoxAgentDevice,
  setSandbox: setAgentDeviceBoxSandbox,
  deleteDevice: deleteAgentDevice,
  getDevice: getAgentDevice,
  issueJoinToken: issueDeviceJoinToken,
  deleteJoinTokens: deleteDeviceJoinTokens,
  teamLimit: teamVcpuLimit,
  withStartLease: withTeamStartLease,
  orderingVcpus: teamOrderingVcpus,
  assertFree: assertFreeAllowance,
  noteUsage: noteBoxUsage,
  clearUpdating: clearBoxUpdateStarted,
}

function requireFlyBox(device: AgentDevice | null, deviceId: string): FlyBoxDevice {
  if (!device?.box || device.box.provider !== 'fly') {
    throw new AppError(404, 'not_found', `No Cerin Box found (${deviceId})`)
  }

  return device as FlyBoxDevice
}

function requireMachineId(device: FlyBoxDevice): string {
  if (!device.box.sandboxId) {
    throw new AppError(409, 'box_state', 'The computer is still being created')
  }

  return device.box.sandboxId
}

export function flyBoxesAvailable(): boolean {
  return Boolean(config.box.fly && boxBackendUrl())
}

async function assertFlyTeamCapacity(
  teamId: string,
  starting: { vcpus: number } | { sandboxId: string },
  deps: typeof defaultDeps,
): Promise<void> {
  const fly = requireFlyBoxConfig()
  const { limit, own } = await deps.teamLimit(teamId)
  const machines = await listFlyMachines(fly, teamId, deps.fetchFn)

  if (!own) {
    await deps.assertFree(teamId, machines.length, 'vcpus' in starting)
  }
  if (limit === undefined) return

  const mapped = machines.map((machine) => ({
    sandboxId: machine.id,
    state: mapFlyState(machine.state),
    vcpus: machine.config?.guest?.cpus ?? 2,
  }))
  const used = runningVcpus(mapped) + (await deps.orderingVcpus(teamId))
  const needed =
    'vcpus' in starting
      ? starting.vcpus
      : (mapped.find((machine) => machine.sandboxId === starting.sandboxId)?.vcpus ?? 0)
  const alreadyRunning =
    'sandboxId' in starting &&
    mapped.some(
      (machine) => machine.sandboxId === starting.sandboxId && machine.state === 'running',
    )

  if (!alreadyRunning) assertWithinLimit(teamId, limit, used, needed)
}

export async function createFlyBox(
  userId: string,
  teamId: string,
  label: string,
  { vcpus, shared }: { vcpus?: number; shared?: { everyone: boolean; userIds: string[] } } = {},
  overrides: FlyBoxDeps = {},
): Promise<AgentDevice> {
  const deps = { ...defaultDeps, ...overrides }
  const fly = requireFlyBoxConfig()
  const url = deps.requireUrl()
  const size = flyBoxSize(vcpus)
  const deviceId = randomUUID()

  return deps.withStartLease(teamId, async () => {
    await assertFlyTeamCapacity(teamId, { vcpus: size.vcpus }, deps)

    const created = await deps.insertDevice(
      userId,
      {
        deviceId,
        label,
        platform: 'linux',
        allowLocalExec: true,
        box: {
          provider: 'fly',
          teamId,
          createdBy: userId,
          vcpus: size.vcpus,
        },
      },
      shared,
    )

    try {
      const { token } = await deps.issueJoinToken(userId, {
        label,
        expiresInSec: JOIN_TOKEN_TTL_SEC,
        deviceId,
      })
      const machine = await createFlyMachine(
        fly,
        {
          name: `cerin-${deviceId.slice(0, 8)}`,
          size,
          env: {
            CERIN_API_URL: url,
            CERIN_JOIN_TOKEN: token,
            CERIN_DEVICE_ID: deviceId,
            CERIN_USER_ID: userId,
            CERIN_TEAM_ID: teamId,
          },
          metadata: { teamId, deviceId, createdBy: userId },
        },
        deps.fetchFn,
      )

      await deps.setSandbox(userId, deviceId, machine.id)
      deps.noteUsage(teamId)

      return { ...created, box: { ...created.box!, sandboxId: machine.id } }
    } catch (error) {
      await deps.deleteJoinTokens(deviceId).catch(() => {})
      await deps.deleteDevice(userId, deviceId).catch(() => {})
      throw error
    }
  })
}

export async function pauseFlyBox(
  userId: string,
  deviceId: string,
  overrides: FlyBoxDeps = {},
): Promise<AgentDevice> {
  const deps = { ...defaultDeps, ...overrides }
  const fly = requireFlyBoxConfig()
  const device = requireFlyBox(await deps.getDevice(userId, deviceId), deviceId)
  const machineId = requireMachineId(device)

  await suspendFlyMachine(fly, machineId, deps.fetchFn)
  await waitForFlyMachineState(fly, machineId, ['suspended', 'stopped', 'destroyed'], deps.fetchFn)
  stateReads.delete(machineId)
  await deps.clearUpdating(userId, deviceId)

  return device
}

export async function resumeFlyBox(
  userId: string,
  deviceId: string,
  overrides: FlyBoxDeps = {},
): Promise<AgentDevice> {
  const deps = { ...defaultDeps, ...overrides }
  const fly = requireFlyBoxConfig()
  const device = requireFlyBox(await deps.getDevice(userId, deviceId), deviceId)
  const machineId = requireMachineId(device)

  if (boxUpdatingSince(device)) {
    throw new AppError(409, 'box_updating', 'The computer is updating and starts again on its own.')
  }
  await deps.withStartLease(device.box.teamId, async () => {
    await assertFlyTeamCapacity(device.box.teamId, { sandboxId: machineId }, deps)
    const issue = () =>
      deps.issueJoinToken(userId, { label: device.label, expiresInSec: JOIN_TOKEN_TTL_SEC, deviceId, reclaim: true })

    if ((await prepareFlyMachineForResume(fly, machineId, issue, deps.fetchFn)) === 'start') {
      await startFlyMachine(fly, machineId, deps.fetchFn)
    }
  })
  stateReads.delete(machineId)
  deps.noteUsage(device.box.teamId)

  return device
}

export async function destroyFlyBox(
  userId: string,
  deviceId: string,
  overrides: FlyBoxDeps = {},
): Promise<boolean> {
  const deps = { ...defaultDeps, ...overrides }
  const fly = requireFlyBoxConfig()
  const device = requireFlyBox(await deps.getDevice(userId, deviceId), deviceId)
  const machineId = device.box.sandboxId

  try {
    if (machineId) {
      await destroyFlyMachine(fly, machineId, deps.fetchFn)
      stateReads.delete(machineId)
    } else {
      const orphans = (await listFlyMachines(fly, device.box.teamId, deps.fetchFn)).filter(
        (machine) => machine.config?.metadata?.deviceId === deviceId,
      )

      for (const orphan of orphans) {
        await destroyFlyMachine(fly, orphan.id, deps.fetchFn)
      }
    }
  } catch (error) {
    await deps.deleteJoinTokens(deviceId)
    logError('agent.box.fly_kill_failed', error, {
      user_id: userId,
      device_id: deviceId,
      team_id: device.box.teamId,
      machine_id: machineId ?? null,
    })

    return false
  }
  await deps.deleteJoinTokens(deviceId)
  deps.noteUsage(device.box.teamId)

  return true
}

export async function flyBoxState(
  device: AgentDevice,
  online: boolean,
  overrides: Pick<FlyBoxDeps, 'fetchFn'> = {},
): Promise<BoxState | 'gone'> {
  const machineId = device.box?.sandboxId

  if (!device.box || !machineId) return 'creating'
  if (online) return 'running'
  const cached = stateReads.get(machineId)
  const read =
    cached && Date.now() - cached.at < STATE_CACHE_MS
      ? cached.read
      : (() => {
          const next = getFlyMachine(requireFlyBoxConfig(), machineId, overrides.fetchFn)
            .then((machine): BoxState | 'gone' => (machine ? mapFlyState(machine.state) : 'gone'))
            .catch((): BoxState => 'error')

          stateReads.set(machineId, { at: Date.now(), read: next })

          return next
        })()
  const state = await read

  return state === 'running' && !device.lastSeenAt ? 'connecting' : state
}

export function clearFlyBoxStateCache(): void {
  stateReads.clear()
}
