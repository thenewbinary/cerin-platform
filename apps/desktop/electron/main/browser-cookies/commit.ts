import { cookieUrl } from './types.ts'

import type { BrowserCookieRecord } from './types.ts'
import type {
  BrowserCookieImportOutcome,
  BrowserCookieImportResult,
} from '../../../src/api/browser-profiles.ts'
import type { Cookies, CookiesSetDetails } from 'electron'

type CookieWriter = Pick<Cookies, 'set' | 'flushStore'>

export type CommitResult = Pick<
  BrowserCookieImportResult,
  'outcome' | 'applied' | 'skipped' | 'failed' | 'durability' | 'error'
>

function details(cookie: BrowserCookieRecord): CookiesSetDetails {
  return {
    url: cookieUrl(cookie),
    name: cookie.name,
    value: cookie.value,
    ...(cookie.hostOnly ? {} : { domain: `.${cookie.host}` }),
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite,
    ...(cookie.expirationDate === undefined ? {} : { expirationDate: cookie.expirationDate }),
  }
}

/**
 * One-way commit. Cancellation is checked only before the first cookie.set; after
 * that the loop and flush settle so the receipt matches what Electron accepted.
 */
export async function commitCookies(
  writer: CookieWriter,
  cookies: BrowserCookieRecord[],
  precommitSkipped: number,
  signal: AbortSignal,
): Promise<CommitResult> {
  if (signal.aborted)
    return {
      outcome: 'canceled-before-commit',
      applied: 0,
      skipped: cookies.length + precommitSkipped,
      failed: 0,
      durability: 'not-written',
      error: 'canceled-before-commit',
    }

  let applied = 0
  let failed = 0
  let committed = false

  for (const cookie of cookies) {
    if (!committed && signal.aborted) {
      return {
        outcome: 'canceled-before-commit',
        applied: 0,
        skipped: cookies.length + precommitSkipped,
        failed: 0,
        durability: 'not-written',
        error: 'canceled-before-commit',
      }
    }
    try {
      await writer.set(details(cookie))
      committed = true
      applied += 1
    } catch {
      failed += 1
    }
  }

  if (applied === 0) {
    return {
      outcome: failed > 0 ? 'failed-before-commit' : 'commit-completed',
      applied: 0,
      skipped: precommitSkipped,
      failed,
      durability: failed > 0 ? 'unknown' : 'not-written',
      error: failed > 0 ? 'commit-failed' : null,
    }
  }

  try {
    await writer.flushStore()
  } catch {
    const outcome: BrowserCookieImportOutcome =
      failed > 0 ? 'partial' : 'commit-completed-but-flush-failed'

    return {
      outcome,
      applied,
      skipped: precommitSkipped,
      failed,
      durability: 'failed',
      error: 'flush-failed',
    }
  }

  return {
    outcome: failed > 0 ? 'partial' : 'commit-completed',
    applied,
    skipped: precommitSkipped,
    failed,
    durability: 'flushed',
    error: failed > 0 ? 'commit-failed' : null,
  }
}
