import { createHash } from 'node:crypto'

export const COMPOSIO_TOOL_POLICY_VERSION = '2026-11-29.2'

export type ComposioToolRiskClass =
  | 'read'
  | 'write'
  | 'publish'
  | 'money'
  | 'destructive'
  | 'credential_export'
  | 'permission_change'
  | 'unknown'

export type ComposioToolAvailability = 'allowed' | 'approval_required' | 'server_denied'

export type ComposioToolPolicyDecision = {
  riskClass: ComposioToolRiskClass
  availability: ComposioToolAvailability
  denyReasonCode:
    | 'money_movement'
    | 'destructive'
    | 'credential_export'
    | 'permission_change'
    | 'unknown_policy'
    | null
  policyVersion: string
}

const MUTATING_TAGS = new Set(['createhint', 'updatehint', 'writeonlyhint', 'destructivehint'])
const DESTRUCTIVE = /\b(?:delete|destroy|purge|remove|revoke|erase|wipe|disable|drop)\b/iu
const MONEY =
  /\b(?:pay|payment|payout|pay-out|transfer|wire|ach|remittance|remit|refund|reversal|reverse|withdraw|deposit|disburse|settlement|charge|capture|trade|execute consent)\b/iu
const CREDENTIAL_EXPORT =
  /\b(?:credentials?|password|secret|api[ _-]?key|private[ _-]?key|access[ _-]?token|refresh[ _-]?token)\b/iu
const PERMISSION_CHANGE =
  /\b(?:permission|permissions|role|roles|collaborator|access control|member access|grant access|revoke access)\b/iu
const PUBLISH =
  /\b(?:publish|post|send|message|comment|reply|newsletter|campaign|tweet|thread|upload|share)\b/iu
const WRITE =
  /\b(?:create|update|set|add|remove|archive|assign|import|move|rename|mark|like|modify|write|change|configure)\b/iu
const READ =
  /\b(?:get|list|search|fetch|read|find|retrieve|describe|about|current|lookup|download|query|preview|info|profile)\b/iu
const RAW_ACTION = /\b(?:raw|proxy|arbitrary|generic[ _-]?request|execute)\b/iu

function tagSet(tags: readonly string[]): Set<string> {
  return new Set(tags.map((tag) => tag.trim().toLowerCase()))
}

function textOf(input: {
  slug: string
  name: string
  description?: string
  tags: readonly string[]
  toolkit?: string
  inputParameters?: Record<string, unknown>
}): string {
  return [
    input.toolkit ?? '',
    input.slug,
    input.name,
    input.description ?? '',
    ...input.tags,
    ...Object.keys(input.inputParameters ?? {}),
  ]
    .join(' ')
    .replace(/[_:/]+/gu, ' ')
}

function rawProxySchema(inputParameters: Record<string, unknown> | undefined): boolean {
  if (!inputParameters) return false
  const keys = new Set(Object.keys(inputParameters).map((key) => key.toLowerCase()))
  const hasTransport =
    keys.has('url') || keys.has('endpoint') || keys.has('raw_request') || keys.has('request_body')
  const hasMethod = keys.has('method') || keys.has('headers')

  return (hasTransport && (hasMethod || keys.has('path') || keys.has('body'))) || keys.has('proxy')
}

/**
 * Advisory upstream hints are only one input. Conflicting or missing evidence
 * selects a stricter class, and hard classes are denied independently of mode.
 */
export function classifyComposioTool(input: {
  slug: string
  name: string
  description?: string
  tags: readonly string[]
  toolkit?: string
  inputParameters?: Record<string, unknown>
  snapshotValid?: boolean
}): ComposioToolPolicyDecision {
  if (input.snapshotValid === false) return denied('unknown', 'unknown_policy')
  const tags = tagSet(input.tags)
  const text = textOf(input)
  const readOnly = tags.has('readonlyhint')
  const mutatingTag = [...MUTATING_TAGS].some((tag) => tags.has(tag))
  const destructive = tags.has('destructivehint') || DESTRUCTIVE.test(text)
  const mutating = mutatingTag || destructive || WRITE.test(text)
  const credentialExport = CREDENTIAL_EXPORT.test(text)
  const permissionChange = PERMISSION_CHANGE.test(text)
  const money = MONEY.test(text)
  const publish = PUBLISH.test(text)
  const raw =
    RAW_ACTION.test(`${input.slug} ${input.name}`.replace(/[_:/]+/gu, ' ')) ||
    rawProxySchema(input.inputParameters)

  if (credentialExport) return denied('credential_export', 'credential_export')
  if (permissionChange) return denied('permission_change', 'permission_change')
  if (money) return denied('money', 'money_movement')
  if (destructive) return denied('destructive', 'destructive')
  if (raw) return denied('unknown', 'unknown_policy')
  if (publish) return approval('publish')
  if (mutating) return approval('write')
  if (readOnly && READ.test(text)) return allowed()

  return denied('unknown', 'unknown_policy')
}

function denied(
  riskClass: Extract<
    ComposioToolRiskClass,
    'money' | 'destructive' | 'credential_export' | 'permission_change' | 'unknown'
  >,
  denyReasonCode: ComposioToolPolicyDecision['denyReasonCode'],
): ComposioToolPolicyDecision {
  return {
    riskClass,
    availability: 'server_denied',
    denyReasonCode,
    policyVersion: COMPOSIO_TOOL_POLICY_VERSION,
  }
}

function approval(
  riskClass: Extract<ComposioToolRiskClass, 'write' | 'publish'>,
): ComposioToolPolicyDecision {
  return {
    riskClass,
    availability: 'approval_required',
    denyReasonCode: null,
    policyVersion: COMPOSIO_TOOL_POLICY_VERSION,
  }
}

function allowed(): ComposioToolPolicyDecision {
  return {
    riskClass: 'read',
    availability: 'allowed',
    denyReasonCode: null,
    policyVersion: COMPOSIO_TOOL_POLICY_VERSION,
  }
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`

  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
    .join(',')}}`
}

export function digestValue(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex')
}

export function redactArguments(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactArguments)
  if (!value || typeof value !== 'object') return value

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      /secret|password|token|api.?key|authorization|private.?key|client.?secret/iu.test(key)
        ? '[redacted]'
        : redactArguments(item),
    ]),
  )
}
