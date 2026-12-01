import type { AnchorRect } from './browser-extension-types.ts'

export const browserExtensionsApi = {
  browserExtensions: (tabId: number) => window.api.browserExtensions(tabId),
  browserExtensionAdd: (id: string, profileId?: string) =>
    window.api.browserExtensionAdd(id, profileId),
  browserExtensionRemove: (id: string, profileId?: string) =>
    window.api.browserExtensionRemove(id, profileId),
  browserExtensionPin: (id: string, pinned: boolean, profileId?: string) =>
    window.api.browserExtensionPin(id, pinned, profileId),
  browserExtensionActivate: (id: string, tabId: number, anchor: AnchorRect) =>
    window.api.browserExtensionActivate(id, tabId, anchor),
  browserExtensionSelectTab: (tabId: number) => window.api.browserExtensionSelectTab(tabId),
  onBrowserExtensionsChanged: (callback: () => void) =>
    window.api.onBrowserExtensionsChanged(callback),
}
