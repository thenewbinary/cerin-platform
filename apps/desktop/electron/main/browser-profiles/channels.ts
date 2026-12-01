import { appWindowOwner } from '../app-window-owner.ts'
import {
  BrowserProfileServiceError,
  createBrowserProfile,
  deleteBrowserProfile,
  listBrowserProfiles,
  renameBrowserProfile,
} from '../browser-sessions.ts'

import { BrowserRuntimeError } from './runtime.ts'
import { BrowserProfileStoreError } from './store.ts'

import type { BrowserErrorCode, BrowserProfilesResult } from '../../../src/api/browser-profiles.ts'
import type { IpcMainInvokeEvent } from 'electron'

function codeOf(error: unknown): BrowserErrorCode | null {
  if (error instanceof BrowserProfileServiceError) return error.code
  if (error instanceof BrowserRuntimeError) return error.code
  if (error instanceof BrowserProfileStoreError) return error.code
  if (error instanceof TypeError) return 'invalid-input'

  return null
}

async function wrapped<T>(
  entity: 'profile',
  operation: () => Promise<T> | T,
): Promise<BrowserProfilesResult<T>> {
  try {
    return { ok: true, value: await operation() }
  } catch (error) {
    const code = codeOf(error)

    if (code) return { ok: false, error: { code, entity } }
    throw error
  }
}

export const browserProfileChannels = {
  'browser-profiles:list': (event: IpcMainInvokeEvent) => {
    appWindowOwner(event)

    return wrapped('profile', listBrowserProfiles)
  },
  'browser-profiles:create': (event: IpcMainInvokeEvent, name: unknown) => {
    appWindowOwner(event)

    return wrapped('profile', () => createBrowserProfile(name as string))
  },
  'browser-profiles:rename': (event: IpcMainInvokeEvent, profileId: unknown, name: unknown) => {
    appWindowOwner(event)

    return wrapped('profile', () => renameBrowserProfile(profileId as string, name as string))
  },
  'browser-profiles:delete': (event: IpcMainInvokeEvent, profileId: unknown) => {
    appWindowOwner(event)

    return wrapped('profile', async () => {
      await deleteBrowserProfile(profileId as string)

      return null
    })
  },
}
