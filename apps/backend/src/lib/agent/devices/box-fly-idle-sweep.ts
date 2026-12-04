// Auto-pauses idle Cerin Boxes (Fly backend) so teams are not billed for idle 24/7 compute.
// Any paused Box wakes automatically on the next agent turn (box-wake.ts).

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { boxAgentBusy, hostAgents } from '@/lib/claude-code-preview/box-update'
import { teams } from '@/lib/identity/shared'
import { logError, logEvent } from '@/lib/observability'
import { claimRun } from '@/lib/redis'

import { pauseFlyBox } from './box-fly'
import { listFlyMachines, mapFlyState } from './box-fly-client'
import { freeAllowance, monthVcpuHours } from './box-free'
import { noteBoxUsage } from './box-usage-history'
import { runtimePresenceStore } from './local-runtime/presence'

const SWEEP_MS = 60_000

export type RunningFlyBox = {
  teamId: string
  userId: string
  deviceId: string
  /** Last create/start/update timestamp reported by the provider, guarding fresh starts. */
  updatedAtMs?: number
}

export type FlyIdleSweepDeps = {
  running: () => Promise<RunningFlyBox[]>
  subscribed: (teamIds: string[]) => Promise<Set<string>>
  monthVcpuHours: typeof monthVcpuHours
  usedAt: (userId: string, deviceId: string) => Promise<number | undefined>
  busy: (teamId: string, userId: string, deviceId: string) => Promise<boolean>
  pause: (userId: string, deviceId: string) => Promise<unknown>
  noteUsage: (teamId: string) => void
  claim: (key: string, ttlMs: number) => Promise<boolean>
}

function parseTimestampMs(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  const ms = Date.parse(raw)

  return Number.isFinite(ms) ? ms : undefined
}

async function listRunningFlyBoxes(): Promise<RunningFlyBox[]> {
  const fly = config.box.fly

  if (!fly) return []
  const machines = await listFlyMachines(fly)

  return machines.flatMap((machine) => {
    if (mapFlyState(machine.state) !== 'running') return []
    const meta = machine.config?.metadata

    if (!meta?.teamId || !meta.deviceId || !meta.createdBy) return []
    const updatedAtMs = parseTimestampMs(machine.updated_at) ?? parseTimestampMs(machine.created_at)

    return [
      {
        teamId: meta.teamId,
        userId: meta.createdBy,
        deviceId: meta.deviceId,
        ...(updatedAtMs !== undefined ? { updatedAtMs } : {}),
      },
    ]
  })
}

const defaultDeps: FlyIdleSweepDeps = {
  running: listRunningFlyBoxes,
  subscribed: async (teamIds) => {
    const valid = teamIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id))

    if (valid.length === 0) return new Set()
    const found = await teams()
      .find({ _id: { $in: valid }, boxVcpuLimit: { $exists: true } }, { projection: { _id: 1 } })
      .toArray()

    return new Set(found.map((team) => team._id.toHexString()))
  },
  monthVcpuHours,
  usedAt: async (userId, deviceId) => (await runtimePresenceStore().get(userId, deviceId))?.usedAt,
  busy: async (teamId, userId, deviceId) => {
    const status = (await runtimePresenceStore().get(userId, deviceId))?.status

    for (const id of status ? hostAgents({ userId, deviceId }, status) : [])
      if (await boxAgentBusy(teamId, id, userId)) return true

    return false
  },
  pause: pauseFlyBox,
  noteUsage: noteBoxUsage,
  claim: claimRun,
}

async function shouldPauseBox(
  box: RunningFlyBox,
  spent: boolean,
  nowMs: number,
  idlePauseMs: number,
  deps: FlyIdleSweepDeps,
): Promise<boolean> {
  if (spent) return true
  const usedAt = await deps.usedAt(box.userId, box.deviceId)
  const lastActiveAt = Math.max(usedAt ?? 0, box.updatedAtMs ?? 0)

  if (lastActiveAt === 0 || nowMs - lastActiveAt < idlePauseMs) return false
  if (await deps.busy(box.teamId, box.userId, box.deviceId)) return false

  // Re-check activity after the async busy probe so fresh traffic is not paused mid-flight.
  const latestUsedAt = await deps.usedAt(box.userId, box.deviceId)

  return nowMs - Math.max(latestUsedAt ?? 0, box.updatedAtMs ?? 0) >= idlePauseMs
}

async function pauseBoxSafely(
  box: RunningFlyBox,
  reason: 'hours' | 'idle',
  deps: FlyIdleSweepDeps,
): Promise<void> {
  try {
    await deps.pause(box.userId, box.deviceId)
    logEvent('info', 'agent.box.fly_idle_paused', {
      team_id: box.teamId,
      device_id: box.deviceId,
      reason,
    })
  } catch (error) {
    logError('agent.box.fly_idle_pause_failed', error, {
      team_id: box.teamId,
      device_id: box.deviceId,
    })
  }
}

export async function sweepIdleFlyBoxes(
  nowMs = Date.now(),
  deps: Partial<FlyIdleSweepDeps> = {},
): Promise<void> {
  const fly = config.box.fly

  if (!fly) return
  const resolved = { ...defaultDeps, ...deps }

  if (!(await resolved.claim('agent:fly-idle-box-sweep', SWEEP_MS - 5_000))) return

  const idlePauseMs = fly.idlePauseMinutes * 60_000
  const running = await resolved.running()

  if (running.length === 0) return

  const byTeam = Map.groupBy(running, (box) => box.teamId)
  const allowance = freeAllowance()
  const subscribed = allowance ? await resolved.subscribed([...byTeam.keys()]) : new Set<string>()

  for (const [teamId, boxes] of byTeam) {
    resolved.noteUsage(teamId)
    const spent =
      Boolean(allowance) &&
      !subscribed.has(teamId) &&
      (await resolved.monthVcpuHours(teamId, nowMs)) >= (allowance?.vcpuHours ?? Infinity)

    for (const box of boxes) {
      if (await shouldPauseBox(box, spent, nowMs, idlePauseMs, resolved)) {
        await pauseBoxSafely(box, spent ? 'hours' : 'idle', resolved)
      }
    }
  }
}
