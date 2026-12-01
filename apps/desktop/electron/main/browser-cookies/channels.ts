import { appWindowOwner } from '../app-window-owner.ts'
import {
  acquireBrowserProfileActivity,
  browserProfileRuntimes,
  browserRuntime,
  BrowserRuntimeError,
} from '../browser-profiles/runtime.ts'

import { cleanStaleChromeImports, discoverChromeProfiles, readChromeCookies } from './chrome.ts'
import { commitCookies } from './commit.ts'
import { chooseCookieFile, parseSelectedTextCookies } from './input.ts'
import { parseCookieImportRequest } from './request.ts'
import { parseSafariBinaryCookies } from './safari.ts'
import { CookieImportError } from './types.ts'

import type { ParsedCookies } from './types.ts'
import type {
  BrowserCookieImportRequest,
  BrowserCookieImportResult,
  BrowserCookieSource,
  BrowserCookieSourceCandidate,
  BrowserErrorCode,
  BrowserProfilesResult,
} from '../../../src/api/browser-profiles.ts'
import type { IpcMainInvokeEvent } from 'electron'

const activeImports = new Map<string, AbortController>()

function failure<T>(code: BrowserErrorCode, entity: 'cookie-import'): BrowserProfilesResult<T> {
  return { ok: false, error: { code, entity } }
}

function codeOf(error: unknown): BrowserErrorCode | null {
  if (error instanceof CookieImportError) return error.code
  if (error instanceof BrowserRuntimeError) return error.code
  if (error instanceof TypeError) return 'invalid-input'

  return null
}

function parsedFailure(
  profileId: string,
  selected: BrowserCookieSource,
  error: BrowserErrorCode,
): BrowserCookieImportResult {
  return {
    profileId,
    source: selected,
    outcome: error === 'canceled-before-commit' ? 'canceled-before-commit' : 'failed-before-commit',
    applied: 0,
    skipped: 0,
    failed: 0,
    durability: 'not-written',
    error,
  }
}

async function parseSource(
  sender: Electron.WebContents,
  selected: BrowserCookieSource,
  candidateId: string | undefined,
  importRoot: string,
  signal: AbortSignal,
): Promise<ParsedCookies> {
  if (selected === 'chrome') {
    if (!candidateId) throw new CookieImportError('source-unavailable')
    const candidate = (await discoverChromeProfiles()).find((item) => item.id === candidateId)

    if (!candidate?.available) throw new CookieImportError('source-unavailable')

    return readChromeCookies(candidate, importRoot)
  }
  if (signal.aborted) throw new CookieImportError('canceled-before-commit')
  const kind = selected === 'safari' ? 'binary' : 'text'
  const file = await chooseCookieFile(sender, kind)

  if (!file) throw new CookieImportError('canceled-before-commit')

  return selected === 'safari'
    ? parseSafariBinaryCookies(file.bytes)
    : parseSelectedTextCookies(file)
}

async function runImport(
  sender: Electron.WebContents,
  input: BrowserCookieImportRequest,
  signal: AbortSignal,
): Promise<BrowserCookieImportResult> {
  const runtime = browserRuntime(input.profileId)
  const release = acquireBrowserProfileActivity(runtime.profile.id)

  try {
    const parsed = await parseSource(
      sender,
      input.source,
      input.sourceCandidateId,
      runtime.importRoot,
      signal,
    )
    const committed = await commitCookies(
      runtime.session.cookies,
      parsed.cookies,
      parsed.skipped,
      signal,
    )

    return {
      profileId: runtime.profile.id,
      source: input.source,
      ...committed,
    }
  } catch (error) {
    return parsedFailure(input.profileId, input.source, codeOf(error) ?? 'source-corrupt')
  } finally {
    release()
  }
}

export async function initBrowserCookieImports(): Promise<void> {
  await Promise.all(
    browserProfileRuntimes().map((runtime) => cleanStaleChromeImports(runtime.importRoot)),
  )
}

export const browserCookieChannels = {
  'browser-cookies:sources': async (
    event: IpcMainInvokeEvent,
    rawSource: unknown,
  ): Promise<BrowserProfilesResult<BrowserCookieSourceCandidate[]>> => {
    appWindowOwner(event)
    try {
      if (rawSource !== 'chrome') throw new CookieImportError('invalid-input')

      return {
        ok: true,
        value: (await discoverChromeProfiles()).map(({ directory: _directory, ...item }) => item),
      }
    } catch (error) {
      return failure(codeOf(error) ?? 'source-unavailable', 'cookie-import')
    }
  },
  'browser-cookies:import': async (
    event: IpcMainInvokeEvent,
    rawRequest: unknown,
  ): Promise<BrowserProfilesResult<BrowserCookieImportResult>> => {
    const sender = appWindowOwner(event)
    let input: BrowserCookieImportRequest

    try {
      input = parseCookieImportRequest(rawRequest)
    } catch (error) {
      return failure(codeOf(error) ?? 'invalid-input', 'cookie-import')
    }
    if (activeImports.has(input.profileId)) return failure('profile-in-use', 'cookie-import')
    const controller = new AbortController()

    activeImports.set(input.profileId, controller)
    try {
      return {
        ok: true,
        value: await runImport(sender, input, controller.signal),
      }
    } catch (error) {
      return failure(codeOf(error) ?? 'commit-failed', 'cookie-import')
    } finally {
      activeImports.delete(input.profileId)
    }
  },
  'browser-cookies:cancel': (
    event: IpcMainInvokeEvent,
    profileId: unknown,
  ): BrowserProfilesResult<null> => {
    appWindowOwner(event)

    if (typeof profileId !== 'string') return failure('invalid-input', 'cookie-import')
    try {
      browserRuntime(profileId)
      activeImports.get(profileId)?.abort()
    } catch (error) {
      return failure(codeOf(error) ?? 'profile-unavailable', 'cookie-import')
    }

    return { ok: true, value: null }
  },
}
