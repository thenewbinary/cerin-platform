import {
  dockHistoryKey,
  parseDockHistory,
  readDockHistorySnapshot,
} from '../../../lib/dockHistory.ts'
import { DEFAULT_BROWSER_PROFILE_ID } from '../../../lib/browserProfiles.ts'
import { emptyNavigation } from '../../../lib/app-routes/parseShared.ts'
import { navigationFromAppPath } from '../../../lib/appRoutes.ts'
import { createWorkspaceTabFromNavigation } from '../../workspaceTabFactory.ts'
import { browserViewId, isWatchedDockTab, setWatchedDockTab } from '../watchedDockTabs.ts'

import { dockMirror } from './dockMirror.ts'
import { sessionKeyOf } from './workspaceState.ts'

import type { DockMirror } from './dockMirror'
import type { WorkspaceState } from './workspaceState'
import type { WorkspaceActions } from './workspaceStore'

/** One browser tab in a conversation's dock, as the iPhone's Dock panel lists it. */
export type DockBrowserTab = { id: string; url: string; title: string; profileId: string }

/**
 * The conversation's browser tabs as its dock holds them: whoever opened them
 * (the agent or the user), restored after a restart or open now. The store
 * hydrates every persisted dock at start, so this is the whole set.
 */
export function dockBrowserTabs(state: WorkspaceState, sessionId: string): DockBrowserTab[] {
  return (state.buckets[sessionKeyOf(sessionId)]?.tabs ?? [])
    .filter((tab) => tab.active === 'team.browser')
    .map((tab) => ({
      id: tab.id,
      url: tab.browserUrl ?? '',
      title: tab.pageMeta?.title ?? tab.restoredTitle ?? '',
      profileId: tab.browserProfileId ?? DEFAULT_BROWSER_PROFILE_ID,
    }))
}

/** How long a watched tab may take to mount and attach its page. */
const ATTACH_TIMEOUT_MS = 15_000

type PaneStore = {
  userId: string
  getState: () => WorkspaceState
  actions: Pick<WorkspaceActions, 'mountTab' | 'closeTab' | 'openTabInSession'>
}

/**
 * A page the phone opens in a dock: an app path from New Tab or history, or a workspace page key.
 * Main validates `profileId` and sends it only with a browser page.
 */
type OpenTarget = ({ href: string } | { page: string }) & { profileId?: string }

/** Every split pane's store; a conversation's dock lives in whichever pane holds it. */
const stores = new Set<PaneStore>()

declare global {
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- merges into Window
  interface Window {
    /** Read by the main process (`dock-mirror.ts`) when the iPhone asks for a dock. */
    cerinDockMirror?: (sessionId: string, teamId: string) => DockMirror | null
    cerinCloseDockTab?: (sessionId: string, tabId: string) => boolean
    cerinOpenDockTab?: (sessionId: string, teamId: string, target: OpenTarget) => string | null
    /**
     * A phone starts watching a dock tab (`browser-view.ts`): its page is mounted and kept
     * painting at `width`x`height`. Resolves the page's webContents id, or null.
     */
    cerinWatchDockTab?: (
      sessionId: string,
      tabId: string,
      width: number,
      height: number,
    ) => Promise<number | null>
    cerinUnwatchDockTab?: (tabId: string) => void
  }
}

/** The pane store holding the conversation's dock, if any pane does. */
const storeWithDock = (sessionId: string) =>
  [...stores].find((store) => store.getState().buckets[sessionKeyOf(sessionId)] !== undefined)

function mirrorDock(sessionId: string, teamId: string): DockMirror | null {
  const store = storeWithDock(sessionId) ?? [...stores][0]

  if (!store) return null
  const history = parseDockHistory(readDockHistorySnapshot(dockHistoryKey(store.userId, teamId)))

  return dockMirror(store.getState(), sessionId, history)
}

function closeDockTab(sessionId: string, tabId: string): boolean {
  const store = [...stores].find((candidate) =>
    candidate.getState().buckets[sessionKeyOf(sessionId)]?.tabs.some((tab) => tab.id === tabId),
  )

  if (!store) return false
  store.actions.closeTab(tabId)

  return true
}

/** Opens a page in the conversation's dock without bringing it on screen; only this team's pages. */
function openDockTab(sessionId: string, teamId: string, target: OpenTarget): string | null {
  const store = storeWithDock(sessionId) ?? [...stores][0]
  const navigation =
    'href' in target
      ? target.href.startsWith(`/teams/${encodeURIComponent(teamId)}/`)
        ? navigationFromAppPath(target.href)
        : null
      : emptyNavigation({ kind: 'team', teamId }, target.page)

  if (!store || navigation?.scope.teamId !== teamId) return null
  const profileId =
    navigation.active === 'team.browser' && target.profileId !== DEFAULT_BROWSER_PROFILE_ID
      ? target.profileId
      : undefined
  const tab = {
    ...createWorkspaceTabFromNavigation(navigation),
    ...(profileId && { browserProfileId: profileId }),
  }

  store.actions.openTabInSession(sessionId, tab)

  return tab.id
}

async function watchDockTab(sessionId: string, tabId: string, width: number, height: number) {
  const store = [...stores].find((candidate) =>
    dockBrowserTabs(candidate.getState(), sessionId).some((tab) => tab.id === tabId),
  )

  // One phone per tab: a second would resize the first's page and end its watch on leaving.
  if (!store || isWatchedDockTab(tabId)) return null
  store.actions.mountTab(sessionId, tabId)
  setWatchedDockTab(tabId, { width, height, sessionId })
  const id = await browserViewId(tabId, ATTACH_TIMEOUT_MS)

  // A page that never attached leaves no watch behind to keep the pane laid out.
  if (id === null) setWatchedDockTab(tabId, null)

  return id
}

/** IDs of the open tabs bound to a profile, in every pane and conversation. */
export function profileTabIds(profileId: string): string[] {
  return [...stores].flatMap((store) =>
    Object.values(store.getState().buckets)
      .flatMap((bucket) => bucket.tabs)
      .filter((tab) => tab.browserProfileId === profileId)
      .map((tab) => tab.id),
  )
}

/** Closes a tab in whichever pane holds it. */
export function closeWorkspaceTab(tabId: string): void {
  const store = [...stores].find((candidate) =>
    Object.values(candidate.getState().buckets).some((bucket) =>
      bucket.tabs.some((tab) => tab.id === tabId),
    ),
  )

  store?.actions.closeTab(tabId)
}

/** Mirrors a pane's docks to the main process, and lets the phone change and watch them, while it is mounted. */
export function exposeDockBrowserTabs(store: PaneStore): () => void {
  stores.add(store)
  window.cerinDockMirror = mirrorDock
  window.cerinCloseDockTab = closeDockTab
  window.cerinOpenDockTab = openDockTab
  window.cerinWatchDockTab = watchDockTab
  window.cerinUnwatchDockTab = (tabId) => setWatchedDockTab(tabId, null)

  return () => {
    stores.delete(store)
  }
}
