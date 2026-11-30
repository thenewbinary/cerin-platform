import { createHash } from 'node:crypto'

/* eslint-disable max-lines -- operation, target, and recursive schema rules stay together for review */

export const COMPOSIO_TOOL_POLICY_VERSION = '2026-11-29.3'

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
const READ_ACTIONS = new Set([
  'GET',
  'LIST',
  'SEARCH',
  'FETCH',
  'READ',
  'FIND',
  'RETRIEVE',
  'DESCRIBE',
  'LOOKUP',
  'DOWNLOAD',
  'QUERY',
  'PREVIEW',
  'INFO',
  'PROFILE',
])
const DESTRUCTIVE_ACTIONS = new Set([
  'DELETE',
  'DESTROY',
  'PURGE',
  'REMOVE',
  'REVOKE',
  'ERASE',
  'WIPE',
  'DISABLE',
  'DROP',
])
const MONEY_ACTIONS = new Set([
  'PAY',
  'CAPTURE',
  'TRANSFER',
  'REFUND',
  'WITHDRAW',
  'REMIT',
  'CHARGE',
  'DISBURSE',
  'DEPOSIT',
  'TRADE',
])
const PUBLISH_ACTIONS = new Set([
  'SEND',
  'PUBLISH',
  'TWEET',
  'SHARE',
  'POST',
  'COMMENT',
  'REPLY',
  'UPLOAD',
])
const WRITE_ACTIONS = new Set([
  'CREATE',
  'UPDATE',
  'SET',
  'ADD',
  'ARCHIVE',
  'ASSIGN',
  'IMPORT',
  'MOVE',
  'RENAME',
  'MARK',
  'LIKE',
  'MODIFY',
  'WRITE',
  'CHANGE',
  'CONFIGURE',
  'EXPORT',
  'UPSERT',
  'INSERT',
  'PATCH',
  'PUT',
  'ATTACH',
])
const RAW_ACTIONS = new Set(['EXECUTE', 'PROXY', 'RAW'])
const MONEY_TARGET =
  /\b(?:payment|payments|payout|payouts|transfer|transfers|refund|refunds|charge|charges|settlement|settlements)\b/iu
const PUBLISH_TARGET =
  /\b(?:post|posts|comment|comments|message|messages|email|emails|tweet|tweets|newsletter|newsletters|campaign|campaigns|thread|threads|content|video|videos)\b/iu
const CREDENTIAL_TARGET =
  /\b(?:credential|credentials|password|passwords|secret|secrets|token|tokens|api\s+key|private\s+key)\b/iu
const PERMISSION_TARGET =
  /\b(?:permission|permissions|role|roles|collaborator|collaborators|member\s+access|access\s+control)\b/iu

function tagSet(tags: readonly string[]): Set<string> {
  return new Set(tags.map((tag) => tag.trim().toLowerCase()))
}

function normalizedWords(value: string): string[] {
  return value
    .replace(/([a-z])([A-Z])/gu, '$1 $2')
    .replace(/[_:/]+/gu, ' ')
    .toUpperCase()
    .split(/\s+/u)
    .filter(Boolean)
}

function operationOf(input: { slug: string; name: string }): {
  action: string | null
  target: string
} {
  for (const source of [input.slug, input.name]) {
    const words = normalizedWords(source)
    const index = words.findIndex(
      (word) =>
        READ_ACTIONS.has(word) ||
        DESTRUCTIVE_ACTIONS.has(word) ||
        MONEY_ACTIONS.has(word) ||
        PUBLISH_ACTIONS.has(word) ||
        WRITE_ACTIONS.has(word) ||
        RAW_ACTIONS.has(word),
    )

    if (index >= 0)
      return { action: words[index] ?? null, target: words.slice(index + 1).join(' ') }
  }

  return { action: null, target: '' }
}

function linkedActions(target: string): Set<string> {
  const words = target.split(/\s+/u).filter(Boolean)
  const actions = new Set<string>()

  for (let index = 1; index < words.length; index++) {
    if (!['OR', 'AND', 'THEN', 'WITH'].includes(words[index - 1] ?? '')) continue
    const action = words[index]

    if (
      action &&
      (READ_ACTIONS.has(action) ||
        DESTRUCTIVE_ACTIONS.has(action) ||
        MONEY_ACTIONS.has(action) ||
        PUBLISH_ACTIONS.has(action) ||
        WRITE_ACTIONS.has(action) ||
        RAW_ACTIONS.has(action))
    )
      actions.add(action)
  }

  return actions
}

function schemaKeys(value: unknown, keys = new Set<string>(), depth = 0): Set<string> {
  if (depth > 8 || !value || typeof value !== 'object') return keys
  if (Array.isArray(value)) {
    for (const item of value) schemaKeys(item, keys, depth + 1)

    return keys
  }

  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    keys.add(key.toLowerCase())
    schemaKeys(item, keys, depth + 1)
  }

  return keys
}

function rawProxySchema(inputParameters: Record<string, unknown> | undefined): boolean {
  if (!inputParameters) return false
  const keys = schemaKeys(inputParameters)
  const hasTransport =
    keys.has('url') || keys.has('endpoint') || keys.has('raw_request') || keys.has('request_body')
  const hasMethod = keys.has('method') || keys.has('headers')

  return (
    (hasTransport && (hasMethod || keys.has('path') || keys.has('body'))) ||
    (keys.has('method') && (keys.has('headers') || keys.has('path') || keys.has('body'))) ||
    keys.has('proxy')
  )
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
  const readOnly = tags.has('readonlyhint')
  const mutatingTag = [...MUTATING_TAGS].some((tag) => tags.has(tag))
  const { action, target } = operationOf(input)
  const linked = linkedActions(target)
  const rawOperation = action !== null && RAW_ACTIONS.has(action)
  const rawLinked = [...linked].some((word) => RAW_ACTIONS.has(word))
  const readOperation = action !== null && READ_ACTIONS.has(action)
  const destructiveOperation =
    (action !== null && DESTRUCTIVE_ACTIONS.has(action)) ||
    [...linked].some((word) => DESTRUCTIVE_ACTIONS.has(word))
  const moneyOperation =
    (action !== null && MONEY_ACTIONS.has(action)) ||
    [...linked].some((word) => MONEY_ACTIONS.has(word)) ||
    (action === 'EXECUTE' && /\bCONSENT\b/u.test(target))
  const publishOperation =
    (action !== null && PUBLISH_ACTIONS.has(action)) ||
    [...linked].some((word) => PUBLISH_ACTIONS.has(word))
  const writeOperation =
    (action !== null && WRITE_ACTIONS.has(action)) ||
    [...linked].some((word) => WRITE_ACTIONS.has(word))
  const credentialTarget = CREDENTIAL_TARGET.test(target)
  const permissionTarget = PERMISSION_TARGET.test(target)
  const moneyTarget = MONEY_TARGET.test(target)
  const publishTarget = PUBLISH_TARGET.test(target)

  if (rawProxySchema(input.inputParameters) || rawOperation || rawLinked)
    return denied('unknown', 'unknown_policy')
  if (credentialTarget) return denied('credential_export', 'credential_export')
  if (permissionTarget && (destructiveOperation || writeOperation))
    return denied('permission_change', 'permission_change')
  if (moneyOperation || (writeOperation && moneyTarget)) return denied('money', 'money_movement')
  if (destructiveOperation || tags.has('destructivehint'))
    return denied('destructive', 'destructive')
  if (publishOperation || (writeOperation && publishTarget)) return approval('publish')
  if (writeOperation) return approval('write')

  if (readOperation) {
    if (mutatingTag) return publishTarget ? approval('publish') : approval('write')

    return readOnly ? allowed() : denied('unknown', 'unknown_policy')
  }

  if (mutatingTag) return publishTarget ? approval('publish') : approval('write')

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
