import { config } from '@/config'
import { AppError } from '@/lib/errors'

import type { FlyMachineEvent } from './box-fly-state'
import type { BoxSize } from './box-instabox-account'
import type { BoxState } from './box-instabox-state'
import type { FlyBoxConfig } from '@/config/box'

/** Supported shared-CPU tiers for Cerin Boxes (min 2 GB RAM for OpenCode + runtime headroom). */
export const FLY_BOX_SIZES: readonly BoxSize[] = [
  { vcpus: 1, memMiB: 2048 },
  { vcpus: 2, memMiB: 2048 },
  { vcpus: 4, memMiB: 4096 },
  { vcpus: 8, memMiB: 8192 },
]

const DEFAULT_FLY_VCPUS = 2
const REQUEST_TIMEOUT_MS = 20_000
const START_CONFLICT_RETRY_MS = 2_000
const START_CONFLICT_MAX_ATTEMPTS = 4

export type FlyMachine = {
  id: string
  state: string
  region?: string
  created_at?: string
  updated_at?: string
  events?: FlyMachineEvent[]
  config?: {
    guest?: { cpus?: number; memory_mb?: number }
    env?: Record<string, string>
    metadata?: Record<string, string>
    [key: string]: unknown
  }
}

export type FlyFetch = typeof fetch

export function isFlyDefaultProvider(): boolean {
  if (config.box.defaultProvider === 'instabox' && config.box.instabox) return false

  return Boolean(config.box.fly)
}

export function requireFlyBoxConfig(): FlyBoxConfig {
  const fly = config.box.fly

  if (!fly) {
    throw new AppError(503, 'box_unavailable', 'Cerin Boxes are not configured')
  }

  return fly
}

/** Resolves a requested vCPU tier, defaulting to 2 vCPUs when unspecified. */
export function flyBoxSize(vcpus?: number): BoxSize {
  const target = vcpus ?? DEFAULT_FLY_VCPUS
  const match = FLY_BOX_SIZES.find((size) => size.vcpus === target)

  if (!match) {
    throw new AppError(400, 'invalid_box_size', `Unsupported computer size: ${String(target)} vCPU`)
  }

  return match
}

/** Maps Fly Machines lifecycle states onto Cerin's BoxState vocabulary. */
export function mapFlyState(state: string): BoxState | 'gone' {
  if (state === 'started' || state === 'starting' || state === 'created') return 'running'
  if (state === 'destroyed' || state === 'destroying') return 'gone'

  return 'paused'
}

function machinesBaseUrl(fly: FlyBoxConfig): string {
  return `${fly.apiUrl}/v1/apps/${encodeURIComponent(fly.appName)}/machines`
}

async function flyRequest(
  fly: FlyBoxConfig,
  path: string,
  init: RequestInit,
  fetchFn: FlyFetch = fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const headers = new Headers(init.headers)

  headers.set('authorization', `Bearer ${fly.apiToken}`)
  if (!headers.has('content-type')) headers.set('content-type', 'application/json')

  try {
    return await fetchFn(`${machinesBaseUrl(fly)}${path}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    throw new AppError(502, 'box_unavailable', 'Could not reach the Cerin Box service', {
      cause: error instanceof Error ? error.message : String(error),
    })
  }
}

async function readFlyError(response: Response, fallback: string): Promise<string> {
  const text = await response.text().catch(() => '')

  if (!text) return `${fallback} (${String(response.status)})`
  try {
    const parsed = JSON.parse(text) as { error?: unknown }

    if (
      typeof parsed.error === 'string' &&
      parsed.error.trim() &&
      !/\bfly(?:\.io)?\b/iu.test(parsed.error)
    ) {
      return parsed.error.trim()
    }
  } catch {
    // Plain-text error body.
  }

  return `${fallback} (${String(response.status)})`
}

export async function createFlyMachine(
  fly: FlyBoxConfig,
  input: {
    name: string
    size: BoxSize
    env: Record<string, string>
    metadata: Record<string, string>
  },
  fetchFn: FlyFetch = fetch,
): Promise<FlyMachine> {
  const response = await flyRequest(
    fly,
    '',
    {
      method: 'POST',
      body: JSON.stringify({
        name: input.name,
        ...(fly.region ? { region: fly.region } : {}),
        config: {
          image: fly.image,
          auto_destroy: false,
          restart: { policy: 'on-failure', max_retries: 3 },
          guest: {
            cpu_kind: 'shared',
            cpus: input.size.vcpus,
            memory_mb: input.size.memMiB,
          },
          env: input.env,
          metadata: input.metadata,
        },
      }),
    },
    fetchFn,
  )

  if (!response.ok) {
    throw new AppError(
      response.status === 429 ? 429 : 502,
      'box_unavailable',
      await readFlyError(response, 'Could not create Cerin Box'),
    )
  }

  const machine = (await response.json()) as Partial<FlyMachine>

  if (typeof machine.id !== 'string' || !machine.id) {
    throw new AppError(502, 'box_unavailable', 'Cerin Box service returned no box id')
  }

  return {
    id: machine.id,
    state: typeof machine.state === 'string' ? machine.state : 'created',
    region: machine.region,
    config: machine.config,
  }
}

export async function getFlyMachine(
  fly: FlyBoxConfig,
  machineId: string,
  fetchFn: FlyFetch = fetch,
  timeoutMs = 5_000,
): Promise<FlyMachine | null> {
  const response = await flyRequest(
    fly,
    `/${encodeURIComponent(machineId)}`,
    { method: 'GET' },
    fetchFn,
    timeoutMs,
  )

  if (response.status === 404) return null
  if (!response.ok) {
    throw new AppError(
      502,
      'box_unavailable',
      await readFlyError(response, 'Could not read Cerin Box state'),
    )
  }

  return (await response.json()) as FlyMachine
}

export async function listFlyMachines(
  fly: FlyBoxConfig,
  teamId?: string,
  fetchFn: FlyFetch = fetch,
): Promise<FlyMachine[]> {
  const response = await flyRequest(fly, '', { method: 'GET' }, fetchFn)

  if (!response.ok) {
    throw new AppError(
      502,
      'box_unavailable',
      await readFlyError(response, 'Could not list Cerin Boxes'),
    )
  }
  const machines = (await response.json()) as FlyMachine[]

  return teamId
    ? machines.filter((machine) => machine.config?.metadata?.teamId === teamId)
    : machines
}

export async function suspendFlyMachine(
  fly: FlyBoxConfig,
  machineId: string,
  fetchFn: FlyFetch = fetch,
): Promise<void> {
  const id = encodeURIComponent(machineId)
  const response = await flyRequest(fly, `/${id}/suspend`, { method: 'POST' }, fetchFn)

  // Already stopped/suspended is an idempotent pause.
  if (response.status === 409) return
  if (response.ok) {
    await flyRequest(fly, `/${id}/wait?state=suspended&timeout=10`, { method: 'GET' }, fetchFn).catch(
      () => {},
    )

    return
  }
  throw new AppError(
    502,
    'box_unavailable',
    await readFlyError(response, 'Could not pause Cerin Box'),
  )
}

export async function startFlyMachine(
  fly: FlyBoxConfig,
  machineId: string,
  fetchFn: FlyFetch = fetch,
  retryDelayMs = START_CONFLICT_RETRY_MS,
): Promise<void> {
  for (let attempt = 1; attempt <= START_CONFLICT_MAX_ATTEMPTS; attempt += 1) {
    const response = await flyRequest(
      fly,
      `/${encodeURIComponent(machineId)}/start`,
      { method: 'POST' },
      fetchFn,
    )

    if (response.ok) return
    // Fly returns 409/412 while a machine is still finishing `suspending`/`stopping` (~2s).
    if ((response.status === 409 || response.status === 412) && attempt < START_CONFLICT_MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs))
      continue
    }
    throw new AppError(
      502,
      'box_unavailable',
      await readFlyError(response, 'Could not start Cerin Box'),
    )
  }
}

export async function destroyFlyMachine(
  fly: FlyBoxConfig,
  machineId: string,
  fetchFn: FlyFetch = fetch,
): Promise<void> {
  const response = await flyRequest(
    fly,
    `/${encodeURIComponent(machineId)}?force=true`,
    { method: 'DELETE' },
    fetchFn,
  )

  if (response.ok || response.status === 404) return
  throw new AppError(
    502,
    'box_unavailable',
    await readFlyError(response, 'Could not delete Cerin Box'),
  )
}
