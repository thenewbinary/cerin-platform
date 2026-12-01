import { useSyncExternalStore } from 'react'

import { api } from '../api'

import type { BrowserProfilesState } from '../lib/browserProfiles'

/**
 * One copy of main's profile catalog for every browser tab. Main sends no
 * change event, so it is read again on first use, on window focus, when a
 * profile menu opens and after every change this window makes.
 */
let state: BrowserProfilesState = { status: 'loading' }
let pending: Promise<BrowserProfilesState> | null = null
const listeners = new Set<() => void>()

function publish(next: BrowserProfilesState) {
  state = next
  for (const listener of listeners) listener()
}

export function refreshBrowserProfiles(): Promise<BrowserProfilesState> {
  pending ??= api
    .browserProfiles()
    .then(
      (answer): BrowserProfilesState =>
        answer.ok
          ? { status: 'ready', profiles: answer.value }
          : { status: 'error', code: answer.error.code },
      // A dropped call keeps the list it already had; with none, tabs stay closed.
      (): BrowserProfilesState =>
        state.status === 'ready' ? state : { status: 'error', code: 'catalog-corrupt' },
    )
    .then((next) => {
      pending = null
      publish(next)

      return next
    })

  return pending
}

const onFocus = () => void refreshBrowserProfiles()

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    window.addEventListener('focus', onFocus)
    void refreshBrowserProfiles()
  }

  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener('focus', onFocus)
  }
}

export function useBrowserProfiles(): BrowserProfilesState {
  return useSyncExternalStore(subscribe, () => state)
}
