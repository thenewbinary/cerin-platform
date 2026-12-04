// A team's vCPU limit, applied where a Box starts: the vCPUs of its running Boxes,
// as instabox reports them, must stay within it. The limit is the team document's
// `boxVcpuLimit`, written by a separate billing service, else the deployment default.
// A team on the default may also have a free allowance (box-free).

import { randomUUID } from 'node:crypto'

import { Sandbox } from '@insforge/instabox-sdk'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { FLY_BOX_SIZES, flyBoxSize, listFlyMachines, mapFlyState } from './box-fly-client'
import { assertFreeAllowance } from './box-free'
import { accountSizes, boxConnection } from './box-instabox-account'
import { QUICK_TIMEOUT_MS, connection, unavailable } from './box-instabox-client'
import { assertWithinLimit, isRunning, runningVcpus } from './box-vcpu'
import { teamOrderingVcpus } from './store'

import type { BoxAccountRef, BoxSize } from './box-instabox-account'

export type { BoxSize } from './box-instabox-account'

/** The team's limit and whether its own document sets it; undefined limit is unlimited. */
export async function teamVcpuLimit(teamId: string) {
  const team = await teams().findOne(
    { _id: new ObjectId(teamId) },
    { projection: { boxVcpuLimit: 1 } },
  )
  const own = team?.boxVcpuLimit

  return { limit: own ?? config.box.defaultVcpuLimit, own: own !== undefined }
}

/** The team's machines with their states and sizes, as instabox knows them. */
async function teamMachines(teamId: string) {
  try {
    const machines = await Sandbox.list({ ...connection(QUICK_TIMEOUT_MS), metadata: { teamId } })

    return machines.map(({ sandboxId, state, machine }) => ({
      sandboxId,
      state,
      vcpus: machine.spec.vcpus,
    }))
  } catch (error) {
    throw unavailable("Could not read the team's computers", error)
  }
}

/** The sizes the Box's account offers, the deployment's when unset, smallest first. */
export async function boxSizes(box?: BoxAccountRef): Promise<BoxSize[]> {
  try {
    return await accountSizes(
      box ? await boxConnection(box, QUICK_TIMEOUT_MS) : connection(QUICK_TIMEOUT_MS),
    )
  } catch (error) {
    if (error instanceof AppError) throw error
    throw unavailable('Could not read the computer sizes', error)
  }
}

/** The size of `vcpus`, the smallest when unset; one the account does not offer is refused. */
export async function boxSize(vcpus?: number, box?: BoxAccountRef): Promise<BoxSize> {
  const sizes = await boxSizes(box)
  const size = vcpus === undefined ? sizes[0] : sizes.find((s) => s.vcpus === vcpus)

  if (!size)
    throw new AppError(
      400,
      'box_size',
      `A computer from Cerin comes with ${sizes.map((s) => String(s.vcpus)).join(' or ')} vCPU`,
    )

  return size
}

/** vCPUs the team's running Boxes use, Boxes still being ordered included. */
export async function teamBoxUsage(teamId: string) {
  const [machines, ordering] = await Promise.all([teamMachines(teamId), teamOrderingVcpus(teamId)])

  return { machines, usedVcpus: runningVcpus(machines) + ordering }
}

async function checkWithinLimit(
  teamId: string,
  { limit, own }: { limit: number; own: boolean },
  starting: { vcpus: number } | { sandboxId: string },
  provider?: string,
) {
  const usage = provider === 'fly' ? await flyTeamBoxUsage(teamId) : await teamBoxUsage(teamId)

  if (!usage) return
  const { machines, usedVcpus } = usage
  // A machine already running, or gone, starts nothing new.
  const vcpus =
    'vcpus' in starting
      ? starting.vcpus
      : machines.find(
          (m) => m.sandboxId === starting.sandboxId && m.state !== 'running' && !isRunning(m.state),
        )?.vcpus

  if (vcpus === undefined) return
  if (!own)
    await assertFreeAllowance(
      teamId,
      machines.filter((m) => m.state !== 'deleted' && m.state !== 'gone').length,
      'vcpus' in starting,
    )
  assertWithinLimit(teamId, limit, usedVcpus, vcpus)
}

/** Refuses, with the 402 a start would give, resuming a Box the team's limit does not allow now. */
export async function assertCanResume(
  teamId: string,
  sandboxId: string,
  provider?: string,
): Promise<void> {
  const { limit, own } = await teamVcpuLimit(teamId)

  if (limit !== undefined) await checkWithinLimit(teamId, { limit, own }, { sandboxId }, provider)
}

/** How long a start may hold the team's start lease if it never releases it. */
const LEASE_MS = 60_000
/** How long a start waits for another start in the same team. */
const LEASE_WAIT_MS = 10_000

async function acquireStartLease(teamId: string): Promise<string | null> {
  const token = randomUUID()
  const deadline = Date.now() + LEASE_WAIT_MS

  do {
    const now = new Date()
    const result = await teams().updateOne(
      { _id: new ObjectId(teamId), $nor: [{ 'boxStartLease.until': { $gt: now } }] },
      { $set: { boxStartLease: { token, until: new Date(now.getTime() + LEASE_MS) } } },
    )

    if (result.matchedCount > 0) return token
    await new Promise((resolve) => setTimeout(resolve, 500))
  } while (Date.now() < deadline)

  return null
}

/** Serializes per-team Box capacity check + start/resume across replicas using a Mongo lease. */
export async function withTeamStartLease<T>(teamId: string, run: () => Promise<T>): Promise<T> {
  if (!ObjectId.isValid(teamId)) return run()
  const token = await acquireStartLease(teamId)

  if (!token)
    throw new AppError(
      409,
      'box_starting',
      'Another computer in this team is starting. Try again in a moment.',
    )
  try {
    return await run()
  } finally {
    // Only our own lease: one that expired may already be someone else's.
    await teams().updateOne(
      { _id: new ObjectId(teamId), 'boxStartLease.token': token },
      { $unset: { boxStartLease: '' } },
    )
  }
}

/**
 * Starts a Box, a new one of `vcpus` or the existing `sandboxId`, only within the team's
 * limit. One start per team at a time: the check and the start are not atomic, so two
 * starts must not race.
 */
export async function startWithinLimit<T>(
  teamId: string,
  starting: { vcpus: number } | { sandboxId: string },
  start: () => Promise<T>,
): Promise<T> {
  const { limit, own } = await teamVcpuLimit(teamId)

  if (limit === undefined) return start()

  return withTeamStartLease(teamId, async () => {
    await checkWithinLimit(teamId, { limit, own }, starting)

    return start()
  })
}

export async function flyTeamBoxUsage(teamId: string, fetchFn?: typeof fetch) {
  const fly = config.box.fly

  if (!fly) return null
  const [raw, ordering] = await Promise.all([
    listFlyMachines(fly, teamId, fetchFn),
    teamOrderingVcpus(teamId),
  ])
  const machines = raw.map((machine) => ({
    sandboxId: machine.id,
    state: mapFlyState(machine.state),
    vcpus: machine.config?.guest?.cpus ?? 2,
  }))

  return { machines, usedVcpus: runningVcpus(machines) + ordering }
}

/** What the Boxes section shows: use against the limit, the sizes to choose from, and where to upgrade. */
export async function boxUsageView(
  teamId: string,
  deps: {
    teamLimit?: typeof teamVcpuLimit
    flyUsage?: (id: string) => Promise<{
      machines: { sandboxId: string; state: string; vcpus: number }[]
      usedVcpus: number
    } | null>
  } = {},
) {
  const { limit, own } = await (deps.teamLimit ?? teamVcpuLimit)(teamId)
  const useFly =
    Boolean(config.box.fly) && (config.box.defaultProvider === 'fly' || !config.box.instabox)
  // A provider outage leaves usage and sizes unknown rather than failing the read.
  const [usage, sizes] = useFly
    ? [await (deps.flyUsage ?? flyTeamBoxUsage)(teamId).catch(() => null), [...FLY_BOX_SIZES]]
    : config.box.instabox
      ? await Promise.all([
          limit !== undefined ? teamBoxUsage(teamId).catch(() => null) : null,
          boxSizes().catch(() => []),
        ])
      : [null, []]

  return {
    /** Null when unlimited. */
    limitVcpus: limit ?? null,
    /** Whether the limit comes from the team's own subscription. */
    subscribed: own,
    usedVcpus: usage?.usedVcpus ?? null,
    /** A new Box's default size. Aligned with `flyBoxSize()` when Fly is active. */
    boxVcpus: useFly ? flyBoxSize().vcpus : (sizes[0]?.vcpus ?? null),
    /** The sizes a new Box can have, smallest first. */
    sizes,
    /** Every Box of the team with its own size; `running` ones count against the limit. */
    boxes: (usage?.machines ?? [])
      .filter((machine) => machine.state !== 'deleted' && machine.state !== 'gone')
      .map(({ sandboxId, state, vcpus }) => ({
        sandboxId,
        vcpus,
        running: state === 'running' || isRunning(state),
      })),
    billingUrl: config.box.billingUrl ?? null,
  }
}
