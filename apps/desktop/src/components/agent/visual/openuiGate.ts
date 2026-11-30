import { GateError, fail, tokenize } from './gateCore.ts'
import { Expander, parseProgram } from './gateProgram.ts'
import { OPENUI_ROOT, VISUAL_LIMITS } from './openuiCatalog.ts'

import type { GateFailure, VisualElement } from './gateCore.ts'

export type { GateFailure, VisualElement, VisualValue } from './gateCore.ts'

/*
 * The host-side gate in front of OpenUI. OpenUI's parser is forgiving: it
 * skips unknown characters, drops excess arguments, keeps undeclared keys and
 * accepts Query, Mutation, $state and @functions. A visual is admitted only
 * when this stricter reader accepts all of it: `root = Visual(...)` first,
 * catalog calls with literal arguments and references, every statement
 * reachable, no cycles, every limit met. The expanded tree it returns lets
 * the renderer confirm OpenUI read the same program.
 */

export type GateResult =
  | { ok: true; tree: VisualElement; statements: number }
  | { ok: false; reason: GateFailure; detail: string }

function checkBudget(body: string): void {
  // OpenUI reads `]]>openui:` lines as message framing; a body that could hold one is refused whole.
  if (body.includes(']]>')) fail('unsupported', 'message marker')
  // UTF-8 never takes fewer bytes than UTF-16 code units, so a long string is over without encoding it.
  if (body.length > VISUAL_LIMITS.bytes) fail('tooLarge', 'bytes')
  if (new TextEncoder().encode(body).length > VISUAL_LIMITS.bytes) fail('tooLarge', 'bytes')
  if (body.split('\n').length > VISUAL_LIMITS.lines) fail('tooLarge', 'lines')
}

function failure(error: unknown): { ok: false; reason: GateFailure; detail: string } {
  if (error instanceof GateError) return { ok: false, reason: error.reason, detail: error.message }

  // A stack overflow or anything unforeseen fails closed.
  return { ok: false, reason: 'invalid', detail: 'unreadable' }
}

/** Checks a complete fenced body. */
export function gateVisual(body: string): GateResult {
  try {
    checkBudget(body)
    const statements = parseProgram(tokenize(body, false).tokens)
    const first = statements.at(0)

    if (first?.name !== 'root')
      return { ok: false, reason: 'invalid', detail: 'root must be first' }
    if (first.value.k !== 'comp' || first.value.name !== OPENUI_ROOT)
      return { ok: false, reason: 'invalid', detail: `root must be ${OPENUI_ROOT}(...)` }
    const expander = new Expander(statements)
    const tree = expander.element(first.value, [OPENUI_ROOT], 1)
    const orphan = statements.slice(1).find((statement) => !expander.reached.has(statement.name))

    if (orphan) return { ok: false, reason: 'invalid', detail: `${orphan.name} is not used` }

    return { ok: true, tree, statements: statements.length }
  } catch (error) {
    return failure(error)
  }
}

/**
 * Checks a body that is still streaming. It never says a visual is valid,
 * only that nothing so far rules it out. Whatever rules it out is final:
 * more text cannot remove it.
 */
export function gatePartialVisual(body: string): { ok: true } | { ok: false; reason: GateFailure } {
  try {
    checkBudget(body)
    const { tokens } = tokenize(body, true)
    let statements = 0

    for (const [index, token] of tokens.entries()) {
      const startsLine = index === 0 || tokens[index - 1].t === 'nl'

      if (!startsLine || token.t !== 'ident' || tokens.at(index + 1)?.t !== '=') continue
      if (statements === 0 && token.v !== 'root') return { ok: false, reason: 'invalid' }
      statements++
      if (statements > VISUAL_LIMITS.statements) return { ok: false, reason: 'tooLarge' }
    }

    return { ok: true }
  } catch (error) {
    return { ok: false, reason: failure(error).reason }
  }
}

/** The start of a source that failed, short enough to show under its status line. */
export function boundedSource(body: string): { text: string; truncated: boolean } {
  const lines = body.split('\n')
  let text = lines.slice(0, VISUAL_LIMITS.fallbackSourceLines).join('\n')
  let truncated = lines.length > VISUAL_LIMITS.fallbackSourceLines

  if (text.length > VISUAL_LIMITS.fallbackSourceChars) {
    let cut = VISUAL_LIMITS.fallbackSourceChars
    const last = text.charCodeAt(cut - 1)

    // Never end on the first half of a surrogate pair.
    if (last >= 0xd800 && last <= 0xdbff) cut--
    text = text.slice(0, cut)
    truncated = true
  }

  return { text, truncated }
}
