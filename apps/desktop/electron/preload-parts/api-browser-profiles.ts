import { ipcRenderer } from 'electron'

import type {
  BrowserCookieImportRequest,
  BrowserCookieSource,
  WindowBrowserProfilesApi,
} from '../../src/api/browser-profiles.ts'

export const browserProfilesApi: WindowBrowserProfilesApi = {
  browserProfiles: () => ipcRenderer.invoke('browser-profiles:list'),
  browserProfileCreate: (name) => ipcRenderer.invoke('browser-profiles:create', name),
  browserProfileRename: (profileId, name) =>
    ipcRenderer.invoke('browser-profiles:rename', profileId, name),
  browserProfileDelete: (profileId) => ipcRenderer.invoke('browser-profiles:delete', profileId),
  browserCookieSources: (source: BrowserCookieSource) =>
    ipcRenderer.invoke('browser-cookies:sources', source),
  browserCookieImport: (request: BrowserCookieImportRequest) =>
    ipcRenderer.invoke('browser-cookies:import', request),
  browserCookieImportCancel: (profileId) => ipcRenderer.invoke('browser-cookies:cancel', profileId),
}
