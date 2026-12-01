import { CookieImportError } from './types.ts'

import type {
  BrowserCookieImportRequest,
  BrowserCookieSource,
} from '../../../src/api/browser-profiles.ts'

function source(value: unknown): BrowserCookieSource {
  if (value === 'chrome' || value === 'file' || value === 'safari') return value

  throw new CookieImportError('invalid-input')
}

/** Accepts only IDs and enums from the renderer; a filesystem path is never part of this contract. */
export function parseCookieImportRequest(value: unknown): BrowserCookieImportRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new CookieImportError('invalid-input')
  const item = value as Record<string, unknown>

  if (
    Object.keys(item).some(
      (key) => key !== 'profileId' && key !== 'source' && key !== 'sourceCandidateId',
    ) ||
    typeof item.profileId !== 'string' ||
    (item.sourceCandidateId !== undefined &&
      (typeof item.sourceCandidateId !== 'string' || item.sourceCandidateId.length > 128))
  )
    throw new CookieImportError('invalid-input')

  return {
    profileId: item.profileId,
    source: source(item.source),
    ...(item.sourceCandidateId === undefined ? {} : { sourceCandidateId: item.sourceCandidateId }),
  }
}
