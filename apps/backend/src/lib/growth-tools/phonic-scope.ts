import { EXTERNAL_UNIT_UPSTREAM_USD } from '@/lib/billing/external-usage'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { forwardRailProxy, resolveProxyUrl } from '@/lib/growth-tools/proxy'

import type { ExternalUsageDeps } from '@/lib/billing/external-usage'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'
import type { Collection } from 'mongodb'

export type PhonicResourceKind = 'agent' | 'conversation'

export type TeamPhonicResource = {
  teamId: string
  kind: PhonicResourceKind
  externalId: string
  createdAt: Date
}

export type PhonicScopeStore = {
  record: (teamId: string, kind: PhonicResourceKind, externalId: string) => Promise<void>
  owns: (teamId: string, kind: PhonicResourceKind, externalId: string) => Promise<boolean>
  listIds: (teamId: string, kind: PhonicResourceKind) => Promise<Set<string>>
}

const phonicResources = (): Collection<TeamPhonicResource> =>
  db().collection<TeamPhonicResource>('team_phonic_resources')

export const defaultPhonicScopeStore: PhonicScopeStore = {
  record: async (teamId, kind, externalId) => {
    await phonicResources().updateOne(
      { teamId, kind, externalId },
      { $setOnInsert: { teamId, kind, externalId, createdAt: new Date() } },
      { upsert: true },
    )
  },
  owns: async (teamId, kind, externalId) =>
    Boolean(
      await phonicResources().findOne({ teamId, kind, externalId }, { projection: { _id: 1 } }),
    ),
  listIds: async (teamId, kind) => {
    const docs = await phonicResources()
      .find({ teamId, kind }, { projection: { externalId: 1 } })
      .toArray()

    return new Set(docs.map((d) => d.externalId))
  },
}

export type PhonicRouteAction =
  | { type: 'create'; kind: PhonicResourceKind }
  | { type: 'list'; kind: PhonicResourceKind }
  | { type: 'item'; kind: PhonicResourceKind; externalId: string }

const AGENTS_ITEM_RE = /^v1\/agents\/([^/]+)(?:\/.*)?$/iu
const CONVERSATIONS_ITEM_RE = /^v1\/conversations\/([^/]+)(?:\/.*)?$/iu

/** Allows only team-scoped Phonic agents/conversations; rejects api_keys, projects, and workspace admin paths. */
export function classifyPhonicSubpath(method: string, subpath: string): PhonicRouteAction {
  const m = method.toUpperCase()
  const clean = subpath.split('/').filter(Boolean).join('/')

  if (clean === 'v1/conversations/outbound_call' && m === 'POST') {
    return { type: 'create', kind: 'conversation' }
  }
  if (clean === 'v1/agents' && m === 'POST') return { type: 'create', kind: 'agent' }
  if (clean === 'v1/agents' && m === 'GET') return { type: 'list', kind: 'agent' }
  if (clean === 'v1/conversations' && m === 'GET') return { type: 'list', kind: 'conversation' }

  const agentMatch = AGENTS_ITEM_RE.exec(clean)

  if (agentMatch?.[1]) return { type: 'item', kind: 'agent', externalId: agentMatch[1] }

  const convMatch = CONVERSATIONS_ITEM_RE.exec(clean)

  if (convMatch?.[1] && convMatch[1].toLowerCase() !== 'outbound_call') {
    return { type: 'item', kind: 'conversation', externalId: convMatch[1] }
  }

  throw new AppError(
    403,
    'phonic_path_forbidden',
    'Only team-scoped Phonic agents and conversations are accessible through this proxy.',
  )
}

export function extractPhonicResourceId(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null
  const rec = payload as Record<string, unknown>
  const direct = rec.conversation_id ?? rec.agent_id ?? rec.id

  if (typeof direct === 'string' && direct.trim()) return direct.trim()
  for (const key of ['conversation', 'agent', 'data']) {
    const nested = rec[key]

    if (nested && typeof nested === 'object') {
      const id = (nested as Record<string, unknown>).id

      if (typeof id === 'string' && id.trim()) return id.trim()
    }
  }

  return null
}

function extractAgentIdentifiers(payload: unknown): string[] {
  const ids = new Set<string>()
  const primary = extractPhonicResourceId(payload)

  if (primary) ids.add(primary)
  if (payload && typeof payload === 'object') {
    const rec = payload as Record<string, unknown>

    for (const candidate of [rec, rec.agent, rec.data]) {
      if (candidate && typeof candidate === 'object') {
        const name = (candidate as Record<string, unknown>).name

        if (typeof name === 'string' && name.trim()) ids.add(name.trim())
      }
    }
  }

  return [...ids]
}

function bodySources(body: Record<string, unknown>): Record<string, unknown>[] {
  const nested =
    body.config && typeof body.config === 'object' ? (body.config as Record<string, unknown>) : null

  return nested ? [body, nested] : [body]
}

function hasForbiddenProjectField(body: Record<string, unknown>): boolean {
  return bodySources(body).some(
    (src) => 'project' in src || 'project_id' in src || 'projectId' in src,
  )
}

/** Verifies every agent referenced by an outbound call belongs to `teamId` and blocks project overrides. */
export async function assertPhonicCallBodyAllowed(
  teamId: string,
  body: Record<string, unknown>,
  scope: PhonicScopeStore,
): Promise<void> {
  if (hasForbiddenProjectField(body)) {
    throw new AppError(
      403,
      'phonic_path_forbidden',
      'Project overrides are not permitted on shared Phonic credentials.',
    )
  }
  const refs = new Set<string>()

  for (const src of bodySources(body)) {
    for (const key of ['agent', 'agent_id', 'agentId']) {
      const value = src[key]

      if (typeof value === 'string' && value.trim()) refs.add(value.trim())
    }
  }
  for (const ref of refs) {
    if (!(await scope.owns(teamId, 'agent', ref))) {
      throw new AppError(
        403,
        'phonic_agent_forbidden',
        `Phonic agent "${ref}" does not belong to this team.`,
      )
    }
  }
}

export function filterPhonicListPayload(payload: unknown, ownedIds: Set<string>): unknown {
  const keep = (item: unknown): boolean => {
    const id = extractPhonicResourceId(item)

    return Boolean(id && ownedIds.has(id))
  }

  if (Array.isArray(payload)) return payload.filter(keep)
  if (!payload || typeof payload !== 'object') return { items: [] }

  const rec = payload as Record<string, unknown>

  for (const listKey of ['agents', 'conversations', 'data', 'items']) {
    if (Array.isArray(rec[listKey])) {
      return { [listKey]: (rec[listKey] as unknown[]).filter(keep) }
    }
  }

  return { items: [] }
}

async function parseJsonRequestBody(
  c: Context<{ Variables: TeamAuthVariables }>,
): Promise<Record<string, unknown>> {
  const raw = await c.req.raw.clone().text()

  if (!raw.trim()) return {}
  try {
    const parsed = JSON.parse(raw) as unknown

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('object required')
    }

    return parsed as Record<string, unknown>
  } catch {
    throw new AppError(400, 'invalid_json', 'Phonic request body must be a JSON object.')
  }
}

async function recordCreatedPhonicResource(
  teamId: string,
  kind: PhonicResourceKind,
  res: Response,
  scope: PhonicScopeStore,
): Promise<void> {
  const payload = await res
    .clone()
    .json()
    .catch(() => null)
  const ids =
    kind === 'agent'
      ? extractAgentIdentifiers(payload)
      : [extractPhonicResourceId(payload)].filter((v): v is string => Boolean(v))

  for (const id of ids) await scope.record(teamId, kind, id)
}

/** Tenant-scoped Phonic proxy: blocks shared credential/workspace paths and isolates agents/conversations per team. */
export async function forwardScopedPhonicProxy(
  c: Context<{ Variables: TeamAuthVariables }>,
  opts: {
    cfg: { apiKey: string; apiUrl: string } | null
    fetchFn: typeof fetch
    scope: PhonicScopeStore
    usageDeps?: ExternalUsageDeps
  },
): Promise<Response> {
  if (!opts.cfg) {
    throw new AppError(503, 'phonic_voice_unavailable', 'Phonic voice is not configured on this server.')
  }

  const resolvedUrl = resolveProxyUrl(opts.cfg.apiUrl, c.req.url, '/phonic/')
  const action = classifyPhonicSubpath(c.req.method, new URL(resolvedUrl).pathname)
  const teamId = c.get('teamId')

  if (action.type === 'item' && !(await opts.scope.owns(teamId, action.kind, action.externalId))) {
    throw new AppError(404, 'not_found', `Phonic ${action.kind} not found for this team.`)
  }
  if (action.type === 'create') {
    const parsedBody = await parseJsonRequestBody(c)

    if (action.kind === 'conversation') {
      await assertPhonicCallBodyAllowed(teamId, parsedBody, opts.scope)
    } else if (hasForbiddenProjectField(parsedBody)) {
      throw new AppError(
        403,
        'phonic_path_forbidden',
        'Project overrides are not permitted on shared Phonic credentials.',
      )
    }
  }

  let ownedListIds: Set<string> | null = null

  if (action.type === 'list') {
    ownedListIds = await opts.scope.listIds(teamId, action.kind)
    if (ownedListIds.size === 0) {
      return c.json(action.kind === 'agent' ? { agents: [] } : { conversations: [] })
    }
  }

  const isBillable = action.type === 'create' && action.kind === 'conversation'
  const res = await forwardRailProxy(c, {
    railName: 'Phonic voice',
    errorPrefix: 'phonic_voice',
    prefix: '/phonic/',
    authMode: 'bearer',
    cfg: opts.cfg,
    fetchFn: opts.fetchFn,
    metering: {
      provider: 'phonic',
      estimateUpstreamUsd: () => (isBillable ? EXTERNAL_UNIT_UPSTREAM_USD.phonicCall : 0),
      usageDeps: opts.usageDeps,
    },
  })

  if (ownedListIds) {
    const payload = await res.json().catch(() => ({}))

    return c.json(filterPhonicListPayload(payload, ownedListIds))
  }
  if (action.type === 'create' && res.ok) {
    await recordCreatedPhonicResource(teamId, action.kind, res, opts.scope)
  }

  return res
}
