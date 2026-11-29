import { OPENUI_FENCE_LANGUAGE } from './openuiCatalog.ts'

/** One top-level ```openui-lang fence in a message's Markdown. */
export type VisualFence = {
  /** The lines between the fences, with the opening fence's indent removed. */
  body: string
  /** False when the message ends before a closing fence. */
  closed: boolean
  /** Offsets of the whole fence, markers included, in the source text. */
  start: number
  end: number
}

type Marker = { indent: number; char: string; length: number; info: string }

/** A fence line: up to three spaces, then three or more backticks or tildes, then the info string. */
function fenceMarker(line: string): Marker | null {
  let indent = 0

  while (line[indent] === ' ') indent++
  const char = line.charAt(indent)

  if (indent > 3 || (char !== '`' && char !== '~')) return null
  let end = indent

  while (line[end] === char) end++
  const length = end - indent

  return length >= 3 ? { indent, char, length, info: line.slice(end) } : null
}

type OpenFence = Marker & { visual: boolean; start: number; lines: string[] }

/**
 * Finds the ```openui-lang fences the way CommonMark reads top-level fenced
 * code: a fence inside another fence (a Markdown example, a longer fence) is
 * content, `~~~openui-lang`, `OpenUI-lang` and `openui-lang title` are other
 * languages, and an unclosed fence runs to the end of the text. Fences inside
 * lists, quotes or HTML are not top level, so they are never matched here and
 * stay ordinary code.
 */
export function scanVisualFences(markdown: string): VisualFence[] {
  const fences: VisualFence[] = []
  let open: OpenFence | null = null
  let offset = 0

  for (const raw of markdown.split('\n')) {
    const lineStart = offset
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    const marker = fenceMarker(line)

    offset += raw.length + 1
    if (!open) {
      // A backtick fence's info string cannot contain a backtick (that is inline code).
      if (marker && !(marker.char === '`' && marker.info.includes('`')))
        open = { ...marker, visual: isVisualOpener(marker), start: lineStart, lines: [] }
      continue
    }
    if (!closes(marker, open)) {
      if (open.visual) open.lines.push(stripIndent(line, open.indent))
      continue
    }
    if (open.visual) fences.push(finished(open, true, Math.min(offset, markdown.length)))
    open = null
  }
  if (open?.visual) fences.push(finished(open, false, markdown.length))

  return fences
}

const isVisualOpener = (marker: Marker) =>
  marker.char === '`' && marker.info.trim() === OPENUI_FENCE_LANGUAGE

const closes = (marker: Marker | null, open: OpenFence) =>
  marker !== null &&
  marker.char === open.char &&
  marker.length >= open.length &&
  marker.info.trim() === ''

const finished = (open: OpenFence, closed: boolean, end: number): VisualFence => ({
  body: open.lines.join('\n'),
  closed,
  start: open.start,
  end,
})

function stripIndent(line: string, indent: number): string {
  let i = 0

  while (i < indent && line[i] === ' ') i++

  return line.slice(i)
}

/** Streamdown hands a fence's code over with a trailing newline; compare without it. */
export function sameFenceBody(code: string, body: string): boolean {
  return trimEnd(code) === trimEnd(body)
}

const trimEnd = (value: string) => value.replaceAll('\r', '').trimEnd()

/**
 * Which fence a code block Streamdown asks about is. Only the first fence of a
 * text part may render, and only when no other fence in the part has the same
 * body (two identical blocks cannot be told apart, so neither renders).
 */
export function visualFenceRole(
  code: string,
  fences: readonly VisualFence[],
): { kind: 'visual'; fence: VisualFence } | { kind: 'literal' } {
  const matches = fences.filter((fence) => sameFenceBody(code, fence.body))
  const first = fences.at(0)

  if (first && matches.length === 1 && matches[0] === first) return { kind: 'visual', fence: first }

  return { kind: 'literal' }
}

/** Applies `transform` to the text outside every visual fence, leaving the fences byte-for-byte. */
export function mapOutsideVisualFences(
  markdown: string,
  transform: (segment: string) => string,
): string {
  const fences = scanVisualFences(markdown)

  if (fences.length === 0) return transform(markdown)
  let out = ''
  let cursor = 0

  for (const fence of fences) {
    out += transform(markdown.slice(cursor, fence.start)) + markdown.slice(fence.start, fence.end)
    cursor = fence.end
  }

  return out + transform(markdown.slice(cursor))
}
