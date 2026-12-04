import { createHash } from 'node:crypto'

import { hasMultimodalInput } from './catalog'

const MAX_STATE_CHARS = 4_000
const TOOL_ERROR_RE =
  /\b(traceback \(most recent call last\)|syntaxerror:|typeerror:|referenceerror:|command failed|exit code [1-9]\d*|permission denied|enoent:|econnrefused|unhandledpromiserejection)\b/i

type NormalizedItem = {
  role: string
  text: string
  isTool: boolean
  isError: boolean
}

export type ExtractedDecisionContext = {
  state: string
  multimodal: boolean
  isToolContinuation: boolean
  hasToolError: boolean
  sessionKey: string | null
}

function readTextFromContent(content: unknown, maxChars: number): string {
  if (typeof content === 'string') return content.slice(0, maxChars)
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  let len = 0

  for (const part of content) {
    if (!part || typeof part !== 'object') continue
    const rec = part as Record<string, unknown>
    let text = ''

    if (typeof rec.text === 'string') text = rec.text
    else if (typeof rec.input_text === 'string') text = rec.input_text
    else if (typeof rec.type === 'string' && rec.type !== 'text' && rec.type !== 'input_text') {
      text = `[${rec.type}]`
    }
    if (!text) continue
    const remaining = maxChars - len

    if (remaining <= 0) break
    const slice = text.slice(0, remaining)

    parts.push(slice)
    len += slice.length
  }

  return parts.join('\n')
}

function looksLikeToolError(text: string, explicitIsError: boolean): boolean {
  if (explicitIsError) return true
  const trimmed = text.trim()

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>

      if (parsed.is_error === true || parsed.ok === false || parsed.success === false) return true
      if (typeof parsed.exit_code === 'number' && parsed.exit_code > 0) return true
      if (typeof parsed.exitCode === 'number' && parsed.exitCode > 0) return true

      return Boolean(parsed.error)
    } catch {
      // Fall through to plain-text error matching.
    }
  }

  return TOOL_ERROR_RE.test(trimmed)
}

function normalizeMessage(msg: unknown): NormalizedItem | null {
  if (!msg || typeof msg !== 'object') return null
  const rec = msg as Record<string, unknown>
  const role = typeof rec.role === 'string' ? rec.role.toLowerCase() : 'user'
  let hasAnthropicToolResult = false
  let explicitToolError = false
  const extraToolTexts: string[] = []

  if (Array.isArray(rec.content)) {
    for (const p of rec.content) {
      if (!p || typeof p !== 'object') continue
      const part = p as Record<string, unknown>

      if (part.type !== 'tool_result') continue
      hasAnthropicToolResult = true
      if (part.is_error === true) explicitToolError = true
      const nested = readTextFromContent(part.content, 2_000)

      if (nested) extraToolTexts.push(nested)
    }
  }
  const text =
    extraToolTexts.length > 0
      ? extraToolTexts.join('\n').slice(0, 2_000)
      : readTextFromContent(rec.content, 2_000)

  return {
    role,
    text,
    isTool: role === 'tool' || hasAnthropicToolResult,
    isError: explicitToolError,
  }
}

function normalizeItems(payload: Record<string, unknown>): NormalizedItem[] {
  if (Array.isArray(payload.messages)) {
    return payload.messages.map(normalizeMessage).filter((x): x is NormalizedItem => x !== null)
  }
  if (typeof payload.input === 'string') {
    return [{ role: 'user', text: payload.input.slice(0, 2_000), isTool: false, isError: false }]
  }
  if (!Array.isArray(payload.input)) return []

  const out: NormalizedItem[] = []

  for (const item of payload.input) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const type = typeof rec.type === 'string' ? rec.type.toLowerCase() : ''
    const role = typeof rec.role === 'string' ? rec.role.toLowerCase() : 'user'
    const isTool = type === 'function_call_output' || type === 'tool_result' || role === 'tool'
    const text =
      typeof rec.output === 'string'
        ? rec.output.slice(0, 2_000)
        : readTextFromContent(rec.content ?? rec.output, 2_000)

    out.push({ role, text, isTool, isError: rec.is_error === true })
  }

  return out
}

/** Builds a compact, bounded state representation for `liquid/d1.3-ultra` without leaking large blobs. */
export function extractDecisionContext(
  teamId: string,
  payload: Record<string, unknown>,
  conversationId?: string,
): ExtractedDecisionContext {
  const multimodal = hasMultimodalInput(payload)
  const items = normalizeItems(payload)
  const toolCount = Array.isArray(payload.tools) ? payload.tools.length : 0
  const last = items.at(-1)
  const isToolContinuation = Boolean(last?.isTool)
  const hasToolError = Boolean(
    isToolContinuation && last && looksLikeToolError(last.text, last.isError),
  )

  const userMessages = items.filter((item) => item.role === 'user' && !item.isTool && item.text)
  const latestUser = userMessages.at(-1)?.text ?? ''
  const previousUser = userMessages.length > 1 ? (userMessages.at(-2)?.text ?? '') : ''

  const trimmedConv = conversationId?.trim()
  const sessionKey = trimmedConv
    ? createHash('sha256')
        .update(`${teamId}\0${trimmedConv}\0${String(userMessages.length)}`)
        .digest('hex')
        .slice(0, 24)
    : null

  const hasCode =
    /```|\b(function|class|import|const |SELECT |CREATE TABLE|Traceback|TypeError)\b/.test(
      latestUser,
    )
  const metaLine = `turns=${String(items.length)}, tools_available=${String(toolCount)}, multimodal=${String(multimodal)}, has_code=${String(hasCode)}`
  const segments = [`Context: ${metaLine}`]

  if (previousUser) segments.push(`Prior user message: ${previousUser.slice(0, 600)}`)
  if (latestUser) segments.push(`Current user request: ${latestUser.slice(0, 2_800)}`)
  else if (last?.text) segments.push(`Latest turn (${last.role}): ${last.text.slice(0, 2_800)}`)

  return {
    state: segments.join('\n\n').slice(0, MAX_STATE_CHARS),
    multimodal,
    isToolContinuation,
    hasToolError,
    sessionKey,
  }
}
