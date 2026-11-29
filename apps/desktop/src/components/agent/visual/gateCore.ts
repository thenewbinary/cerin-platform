import { COMPONENTS_BY_NAME, VISUAL_LIMITS } from './openuiCatalog.ts'

/** Why a visual is not rendered; each maps to one fallback message. */
export type GateFailure = 'invalid' | 'unsupported' | 'tooLarge' | 'incomplete'

export type VisualValue = string | number | boolean | null | VisualValue[] | VisualElement

export type VisualElement = {
  type: 'element'
  typeName: string
  props: Record<string, VisualValue>
}

export class GateError extends Error {
  readonly reason: GateFailure

  constructor(reason: GateFailure, detail: string) {
    super(detail)
    this.reason = reason
  }
}

export function fail(reason: GateFailure, detail: string): never {
  throw new GateError(reason, detail)
}

export type Token =
  | { t: 'nl' }
  | { t: '(' | ')' | '[' | ']' | ',' | '=' }
  | { t: 'str'; v: string }
  | { t: 'num'; v: number }
  | { t: 'bool'; v: boolean }
  | { t: 'null' }
  | { t: 'ident'; v: string }
  | { t: 'type'; v: string }

/** Characters that start OpenUI features the catalog does not allow. */
const UNSUPPORTED = new Set("$@{}:.?!<>&|+*/%#'`-")
const PUNCTUATION = new Set(['(', ')', '[', ']', ','])
// Bidirectional overrides and isolates can make a caption read differently from its text.
const BIDI_CONTROLS = /[‪-‮⁦-⁩]/
const WORD = /\w/
const WORD_START = /[A-Za-z_]/
const NUMBER = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/
/** A number still arriving: `12`, `1.`, `3e`, `3e-`. */
const NUMBER_PREFIX = /^-?\d+(?:\.\d*)?(?:[eE][+-]?\d*)?$/
const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9'

/** A token cut off by the end of a still-streaming body. */
class Truncated extends Error {}

type Cursor = { src: string; i: number; partial: boolean }

const cutOff = (cursor: Cursor, detail: string): never => {
  if (cursor.partial) throw new Truncated()

  return fail('invalid', detail)
}

function readString(cursor: Cursor): Token {
  const { src } = cursor
  let j = cursor.i + 1

  while (j < src.length && src[j] !== '"') {
    if (src.charCodeAt(j) < 0x20) fail('invalid', 'control character in a string')
    j += src[j] === '\\' ? 2 : 1
  }
  if (j >= src.length) cutOff(cursor, 'unterminated string')
  let value: unknown

  try {
    value = JSON.parse(src.slice(cursor.i, j + 1))
  } catch {
    fail('invalid', 'malformed string escape')
  }
  if (typeof value !== 'string' || BIDI_CONTROLS.test(value))
    fail('invalid', 'malformed string or bidirectional control')
  cursor.i = j + 1

  return { t: 'str', v: value }
}

function readNumber(cursor: Cursor): Token {
  const rest = cursor.src.slice(cursor.i)

  if (cursor.partial && NUMBER_PREFIX.test(rest)) throw new Truncated()
  const raw = NUMBER.exec(rest)?.[0] ?? ''
  const next = rest.at(raw.length)

  if (next !== undefined && (WORD.test(next) || next === '.'))
    fail('invalid', `malformed number ${raw}${next}`)
  const value = Number(raw)

  if (!Number.isFinite(value) || Math.abs(value) > VISUAL_LIMITS.magnitude)
    fail('invalid', `number out of range ${raw}`)
  cursor.i += raw.length

  return { t: 'num', v: value }
}

const KEYWORDS: Record<string, Token> = {
  true: { t: 'bool', v: true },
  false: { t: 'bool', v: false },
  null: { t: 'null' },
}

function readWord(cursor: Cursor): Token {
  const { src } = cursor
  let j = cursor.i + 1

  while (j < src.length && WORD.test(src[j])) j++
  if (j >= src.length && cursor.partial) throw new Truncated()
  const word = src.slice(cursor.i, j)
  const upper = /^[A-Z]/.test(word)

  cursor.i = j
  // Query, Mutation and every other name outside the catalog stop here.
  if (upper && !COMPONENTS_BY_NAME.has(word)) fail('unsupported', `component ${word}`)

  return KEYWORDS[word] ?? { t: upper ? 'type' : 'ident', v: word }
}

function readSymbol(cursor: Cursor): Token {
  const { src, i } = cursor
  const c = src[i]

  if (c === '=' && src[i + 1] === '=') fail('unsupported', 'comparison operator')
  if (c === '-' && i === src.length - 1) cutOff(cursor, 'dangling minus')
  if (c !== '\n' && !PUNCTUATION.has(c) && c !== '=')
    fail(
      UNSUPPORTED.has(c) ? 'unsupported' : 'invalid',
      `character U+${(c.codePointAt(0) ?? 0).toString(16)}`,
    )
  cursor.i++

  return c === '\n' ? { t: 'nl' } : { t: c as '(' }
}

function readToken(cursor: Cursor): Token {
  const { src, i } = cursor
  const c = src[i]

  if (c === '"') return readString(cursor)
  if (isDigit(c) || (c === '-' && isDigit(src[i + 1]))) return readNumber(cursor)
  if (WORD_START.test(c)) return readWord(cursor)

  return readSymbol(cursor)
}

/**
 * Tokens of the allowed subset. With `partial`, a final token the stream cut
 * off is left out and `truncated` is set, instead of failing.
 */
export function tokenize(src: string, partial: boolean): { tokens: Token[]; truncated: boolean } {
  const cursor: Cursor = { src, i: 0, partial }
  const tokens: Token[] = []

  try {
    while (cursor.i < src.length) {
      const c = src[cursor.i]

      if (c === ' ' || c === '\t' || c === '\r') cursor.i++
      else tokens.push(readToken(cursor))
    }
  } catch (error) {
    if (error instanceof Truncated) return { tokens, truncated: true }
    throw error
  }

  return { tokens, truncated: false }
}
