/** A persistent identity in the Dock browser. Partitions are derived in main, never stored here. */
export type BrowserProfile = {
  id: string
  name: string
  partition: string
  isDefault: boolean
  state: 'active' | 'quarantined'
  createdAt: string
  updatedAt: string
}

export type BrowserProfilesResult<T> =
  | { ok: true; value: T }
  | {
      ok: false
      error: {
        code: BrowserErrorCode
        entity: 'profile' | 'cookie-import' | 'extension' | 'download'
      }
    }

export type BrowserErrorCode =
  | 'invalid-input'
  | 'not-authorized'
  | 'profile-not-found'
  | 'profile-unavailable'
  | 'profile-in-use'
  | 'default-profile-immutable'
  | 'catalog-corrupt'
  | 'catalog-write-failed'
  | 'cleanup-failed'
  | 'source-unavailable'
  | 'source-permission-denied'
  | 'source-unsupported'
  | 'source-corrupt'
  | 'source-too-large'
  | 'commit-failed'
  | 'flush-failed'
  | 'canceled-before-commit'

export type BrowserCookieSource = 'chrome' | 'file' | 'safari'

/** Only an opaque ID crosses IPC; the main process resolves it to a bounded source. */
export type BrowserCookieSourceCandidate = {
  id: string
  label: string
  source: BrowserCookieSource
  available: boolean
  reason: BrowserErrorCode | null
}

export type BrowserCookieImportRequest = {
  profileId: string
  source: BrowserCookieSource
  sourceCandidateId?: string
}

export type BrowserCookieImportOutcome =
  | 'partial'
  | 'failed-before-commit'
  | 'canceled-before-commit'
  | 'commit-completed'
  | 'commit-completed-but-flush-failed'

export type BrowserCookieDurability = 'not-written' | 'flushed' | 'failed' | 'unknown'

export type BrowserCookieImportResult = {
  profileId: string
  source: BrowserCookieSource
  outcome: BrowserCookieImportOutcome
  applied: number
  skipped: number
  failed: number
  durability: BrowserCookieDurability
  error: BrowserErrorCode | null
}

/** The complete app-owned preload surface for browser-profile and cookie operations. */
export type WindowBrowserProfilesApi = {
  browserProfiles(): Promise<BrowserProfilesResult<BrowserProfile[]>>
  browserProfileCreate(name: string): Promise<BrowserProfilesResult<BrowserProfile>>
  browserProfileRename(
    profileId: string,
    name: string,
  ): Promise<BrowserProfilesResult<BrowserProfile>>
  browserProfileDelete(profileId: string): Promise<BrowserProfilesResult<null>>
  browserCookieSources(
    source: BrowserCookieSource,
  ): Promise<BrowserProfilesResult<BrowserCookieSourceCandidate[]>>
  browserCookieImport(
    request: BrowserCookieImportRequest,
  ): Promise<BrowserProfilesResult<BrowserCookieImportResult>>
  browserCookieImportCancel(profileId: string): Promise<BrowserProfilesResult<null>>
}
