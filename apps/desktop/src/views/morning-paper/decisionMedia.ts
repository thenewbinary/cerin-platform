import { parseChoiceRequest } from '../../components/agent/panel/connectCardModel.ts'
import { clickOptions, formQuestions } from '../../components/agent/panel/decisionFormModel.ts'
import { botChatQuestion } from '../../components/channels/botChatQuestion.ts'
import { t } from '../../i18n/index.ts'

import type { AgentInputRequest } from '../../api/agent-input-request.ts'

/**
 * A draft's picture or clip. Only an HTTPS `url` is ever loaded; a workspace
 * `path` lives on the Bot's computer and is shown by name.
 */
export type DecisionMedia =
  | { kind: 'image' | 'video'; url: string; label: string }
  | { kind: 'image' | 'video'; path: string; label: string }

const SHOWN = 2
const IMAGE = /\.(png|jpe?g|webp|gif)$/i
const VIDEO = /\.(mp4|mov|webm)$/i
const MARKDOWN_IMAGE = /!\[([^\]]*)\]\((https:\/\/[^\s)]+)\)/g
const LINK = /https?:\/\/[^\s<>"'`)\]]+/g
const WORD = /[^\s`'"()<>[\]]+/g
const LIST_MARK = /^(?:[-*+]|\d+\.)\s/
const LINK_TARGET = /\]\([^)\s]*\)/g

const basename = (path: string) => path.split('/').findLast(Boolean) ?? path

/** `text` without any of `marks` at its start or end. */
function trimMarks(text: string, marks: string, start = true) {
  let from = 0
  let to = text.length

  if (start) while (from < to && marks.includes(text[from])) from++
  while (to > from && marks.includes(text[to - 1])) to--

  return text.slice(from, to)
}

function mediaKind(path: string): 'image' | 'video' | null {
  if (IMAGE.test(path)) return 'image'
  if (VIDEO.test(path)) return 'video'

  return null
}

function urlMedia(raw: string, alt?: string): DecisionMedia | null {
  let url: URL

  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  const kind = alt === undefined ? mediaKind(url.pathname) : 'image'

  if (!kind) return null
  const name = alt?.trim() || decodeURIComponent(basename(url.pathname)) || url.hostname

  return { kind, url: url.href, label: name }
}

/** Up to two pictures or clips a decision's draft points at, in the order it names them. */
export function extractDecisionMedia(body: string | undefined): DecisionMedia[] {
  if (!body) return []
  const found: { at: number; media: DecisionMedia }[] = []
  // Each match is blanked once read, so a URL is not read again as a path.
  let rest = body
  const blank = (match: string, at: number) => {
    rest = rest.slice(0, at) + ' '.repeat(match.length) + rest.slice(at + match.length)
  }

  for (const match of body.matchAll(MARKDOWN_IMAGE)) {
    const media = urlMedia(match[2], match[1])

    if (media) found.push({ at: match.index, media })
    blank(match[0], match.index)
  }
  for (const match of rest.matchAll(LINK)) {
    // A sentence's closing mark is not part of the address.
    const media = urlMedia(trimMarks(match[0], '.,;:!?', false))

    if (media) found.push({ at: match.index, media })
    blank(match[0], match.index)
  }
  // A workspace file counts when it names a folder or is backticked.
  for (const match of rest.matchAll(WORD)) {
    const path = trimMarks(match[0], '.,;:!?', false)
    const kind = mediaKind(path)

    if (kind && (path.includes('/') || rest[match.index - 1] === '`'))
      found.push({ at: match.index, media: { kind, path, label: basename(path) } })
  }
  const seen = new Set<string>()

  found.sort((a, b) => a.at - b.at)

  return found
    .map(({ media }) => media)
    .filter((media) => {
      const key = 'url' in media ? media.url : media.path

      if (seen.has(key)) return false
      seen.add(key)

      return true
    })
    .slice(0, SHOWN)
}

/** A draft's text without its Markdown: images dropped, links kept as their words. */
export function previewDecisionBody(body: string | undefined): string | null {
  if (!body) return null
  const words = body
    .replaceAll(/!\[[^\]]*\]\([^)\s]*\)/g, ' ')
    .replaceAll(LINK_TARGET, ' ')
    .split('\n')
    .map((line) => line.trimStart().replace(LIST_MARK, ''))
    .join(' ')
    .replaceAll(/[`*#>[\]]+|~~/g, ' ')
    .split(/\s+/)
    .map((word) => trimMarks(word, '_'))
    .filter(Boolean)

  return words.length > 0 ? words.join(' ') : null
}

/** The question's own options that one click can answer with, up to three. */
export function quickDecisionChoices(request: AgentInputRequest): string[] {
  const { part, typed } = botChatQuestion(request)
  const choice = parseChoiceRequest(part.input)

  if (!choice) return []
  const questions = formQuestions(choice)

  if (!typed && !questions.some((question) => question.options.length > 0)) return []

  return (clickOptions(questions) ?? []).slice(0, 3)
}

/** Whether words typed here answer it, as the Inbox's answer field sends them: one single-answer question that takes words. */
export function typedDecision(request: AgentInputRequest): boolean {
  const { part, typed } = botChatQuestion(request)
  const choice = parseChoiceRequest(part.input)

  return typed && choice !== null && clickOptions(formQuestions(choice)) !== undefined
}

export function decisionCategoryLabel(category: string): string | null {
  if (category === 'approval') return t('Approval')
  if (category === 'integration') return t('Connect')
  if (category === 'computer') return t('Computer')
  if (category === 'credential') return t('Credential')

  return null
}
