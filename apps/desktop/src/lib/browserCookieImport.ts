import { t } from '../i18n/index.ts'

import { CATALOG_CORRUPT } from './browserProfiles.ts'

import type {
  BrowserCookieImportResult,
  BrowserCookieSource,
  BrowserErrorCode,
  BrowserProfilesResult,
} from '../api/browser-profiles'

export function sourceName(source: BrowserCookieSource): string {
  if (source === 'chrome') return t('Chrome')
  if (source === 'safari') return t('Safari')

  return t('the cookie file')
}

/** What the import dialog shows once main answers, and which footer button closes it. */
export type ImportReceipt = {
  lines: string[]
  footer: 'retry' | 'again' | 'done'
}

/**
 * The copy decision table: the first matching row wins. Success needs a flushed
 * write, a zero-write failure needs nothing written, and anything in between is
 * reported as unconfirmed rather than guessed.
 */
export function importReceipt(
  answer: BrowserProfilesResult<BrowserCookieImportResult>,
  source: BrowserCookieSource,
  profile: string,
): ImportReceipt {
  const result: BrowserCookieImportResult = answer.ok
    ? answer.value
    : {
        profileId: '',
        source,
        outcome:
          answer.error.code === 'canceled-before-commit'
            ? 'canceled-before-commit'
            : 'failed-before-commit',
        applied: 0,
        skipped: 0,
        failed: 0,
        durability: 'not-written',
        error: answer.error.code,
      }
  const { applied, durability, error, outcome } = result
  const skipped = result.skipped + result.failed
  const total = applied + skipped
  const from = sourceName(source)
  const nothingWritten = applied === 0 && durability === 'not-written'
  const retry = (line: string): ImportReceipt => ({ lines: [line], footer: 'retry' })

  if (nothingWritten) {
    if (error === 'catalog-corrupt') return { lines: [CATALOG_CORRUPT()], footer: 'done' }
    if (error === 'profile-not-found') {
      return retry(t('That profile no longer exists. Choose another profile and try again.'))
    }
    if (error === 'profile-unavailable') {
      return retry(t('That profile is not available. Choose another profile and try again.'))
    }
    if (error === 'profile-in-use') {
      return retry(
        t('{profile} is busy. Wait for the other import or change to finish, then try again.', {
          profile,
        }),
      )
    }
    if (error === 'not-authorized' || error === 'invalid-input') return retry(failed(from, profile))
    if (outcome === 'canceled-before-commit') {
      return retry(t('Import canceled. No cookies were added.'))
    }
    if (outcome === 'failed-before-commit') return retry(sourceProblem(error, source, profile))
  }
  const unsaved =
    outcome === 'commit-completed-but-flush-failed' ||
    durability === 'failed' ||
    durability === 'unknown' ||
    error === 'flush-failed'

  if (applied > 0 && !unsaved && durability === 'flushed') {
    const note = t('Open pages in {profile} may need a reload to show you as signed in.', {
      profile,
    })

    if (skipped === 0 && outcome === 'commit-completed') {
      const line =
        applied === 1
          ? t('Imported 1 cookie from {source} into {profile}.', { source: from, profile })
          : t('Imported {imported} cookies from {source} into {profile}.', {
              imported: applied,
              source: from,
              profile,
            })

      return { lines: [line, note], footer: 'done' }
    }
    // A cancel that lands after the first write reports what was added, never "canceled".
    if (
      (skipped > 0 && (outcome === 'partial' || outcome === 'commit-completed')) ||
      outcome === 'canceled-before-commit'
    ) {
      return {
        lines: [
          t('Imported {imported} of {total} cookies into {profile}. {skipped} were not imported.', {
            imported: applied,
            total,
            profile,
            skipped,
          }),
          t('Expired cookies are skipped, and cookies the profile refused are not added.'),
          note,
        ],
        footer: 'done',
      }
    }
  }
  const settled = durability === 'not-written' || durability === 'flushed'

  if (applied === 0 && skipped > 0 && settled && error === null) {
    return retry(t('No cookies were imported. {skipped} were expired or refused.', { skipped }))
  }
  if (applied === 0 && skipped === 0 && outcome === 'commit-completed' && settled) {
    const line =
      source === 'file'
        ? t('That file has no cookies to import.')
        : t(
            'No cookies found in {source}. Check that you are signed in to sites there, then try again.',
            {
              source: from,
            },
          )

    return { lines: [line], footer: 'done' }
  }
  if (applied > 0 && unsaved) {
    return {
      lines: [
        t(
          'Cerin added {imported} of {total} cookies to {profile}, but could not confirm they were saved. Some may be lost when you quit Cerin. Import again to be sure.',
          { imported: applied, total, profile },
        ),
      ],
      footer: 'again',
    }
  }

  return {
    lines: [
      t(
        'Cerin could not confirm what was added to {profile}. Open pages may show some cookies. Import again to be sure.',
        { profile },
      ),
    ],
    footer: 'again',
  }
}

function failed(from: string, profile: string): string {
  return t('Could not import cookies from {source}. Nothing was added to {profile}.', {
    source: from,
    profile,
  })
}

function sourceProblem(
  error: BrowserErrorCode | null,
  source: BrowserCookieSource,
  profile: string,
): string {
  const chrome = source === 'chrome'
  const safari = source === 'safari'

  if (error === 'source-permission-denied') {
    if (chrome) {
      return t(
        'Cerin could not get access to Chrome cookies. Try again, and allow access if macOS asks.',
      )
    }
    if (safari) {
      return t(
        'macOS did not let Cerin open that file. Choose a copy of Cookies.binarycookies that you can open, then try again.',
      )
    }

    return t('macOS did not let Cerin open that file. Choose a file you can open, then try again.')
  }
  if (error === 'source-unavailable') {
    if (chrome) {
      return t(
        'Could not find {source} on this Mac. Install it, or import from a cookie file instead.',
        { source: sourceName(source) },
      )
    }

    return t('Could not open that file. It may have moved or changed. Choose it again.')
  }
  if (error === 'source-unsupported') {
    if (chrome) return CHROME_UNSUPPORTED()
    if (safari) {
      return t(
        'Cerin cannot read this Safari cookie file because it uses a format Cerin does not support.',
      )
    }

    return t(
      'Cerin cannot import that file. Use a Netscape cookies.txt, Cerin cookie JSON or Playwright storage-state file without partitioned cookies.',
    )
  }
  if (error === 'source-corrupt') {
    if (chrome) return CHROME_UNREADABLE()
    if (safari) {
      return t('Could not read that file. Choose a Cookies.binarycookies file and try again.')
    }

    return t('Could not read that file. Choose a cookie export and try again.')
  }
  if (error === 'source-too-large') {
    if (chrome) {
      return t('This Chrome cookie database is too large to import. Use a cookie file instead.')
    }

    return t(
      'That file is too large to import. Cerin accepts up to 16 MB and 5,000 cookies. Export fewer cookies and try again.',
    )
  }

  return failed(sourceName(source), profile)
}

/** Why a Chrome profile cannot be read: a discovery refusal or a candidate's reason. */
export function chromeProblem(reason: BrowserErrorCode | null): string {
  return reason !== null && CHROME_SOURCE_PROBLEMS.has(reason)
    ? sourceProblem(reason, 'chrome', '')
    : CHROME_UNSUPPORTED()
}

const CHROME_SOURCE_PROBLEMS = new Set<BrowserErrorCode>([
  'source-permission-denied',
  'source-unavailable',
  'source-corrupt',
  'source-too-large',
])

export const CHROME_UNSUPPORTED = () =>
  t(
    'Cerin cannot import from this Chrome profile. Chrome import requires the installed Cerin app on macOS and a Chrome version Cerin supports.',
  )

export const CHROME_UNREADABLE = () =>
  t('Cerin could not read this Chrome profile’s cookies. Try again, or use a cookie file instead.')
