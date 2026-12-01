import type { BrowserCookieImportRequest, BrowserCookieSource } from './browser-profiles.ts'

export const browserProfilesApi = {
  browserProfiles: () => window.api.browserProfiles(),
  browserProfileCreate: (name: string) => window.api.browserProfileCreate(name),
  browserProfileRename: (profileId: string, name: string) =>
    window.api.browserProfileRename(profileId, name),
  browserProfileDelete: (profileId: string) => window.api.browserProfileDelete(profileId),
  browserCookieSources: (source: BrowserCookieSource) => window.api.browserCookieSources(source),
  browserCookieImport: (request: BrowserCookieImportRequest) =>
    window.api.browserCookieImport(request),
  browserCookieImportCancel: (profileId: string) => window.api.browserCookieImportCancel(profileId),
}
