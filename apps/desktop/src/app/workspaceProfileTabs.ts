import type { PersistedWorkspaceBySession, PersistedWorkspaceTab } from './workspacePersistence'

/** One dock's profile-bound tabs, each at its place in the whole strip. */
type ProfileTabsBucket = {
  activeIndex: number
  tabs: { index: number; tab: PersistedWorkspaceTab }[]
}

export type PersistedProfileTabs = {
  version: 1
  buckets: Record<string, ProfileTabsBucket>
}

/** The Default-only strip a build without profiles reads, and the rest beside it. */
export function splitProfileTabs(bySession: PersistedWorkspaceBySession): {
  defaults: PersistedWorkspaceBySession
  profileTabs: PersistedProfileTabs
} {
  const defaults: PersistedWorkspaceBySession = {}
  const buckets: Record<string, ProfileTabsBucket> = {}

  for (const [key, workspace] of Object.entries(bySession)) {
    const bound = workspace.tabs.flatMap((tab, index) =>
      tab.browserProfileId ? [{ index, tab }] : [],
    )
    const rest = workspace.tabs.filter((tab) => !tab.browserProfileId)
    const active = workspace.tabs[workspace.activeIndex]

    if (bound.length > 0) buckets[key] = { activeIndex: workspace.activeIndex, tabs: bound }
    if (rest.length > 0) {
      defaults[key] = { tabs: rest, activeIndex: Math.max(0, rest.indexOf(active)) }
    }
  }

  return { defaults, profileTabs: { version: 1, buckets } }
}

function isProfileTabEntry(value: unknown): value is ProfileTabsBucket['tabs'][number] {
  if (!value || typeof value !== 'object') return false
  const { index, tab } = value as { index?: unknown; tab?: Partial<PersistedWorkspaceTab> | null }

  return (
    Number.isInteger(index) &&
    (index as number) >= 0 &&
    !!tab &&
    typeof tab === 'object' &&
    Array.isArray(tab.navHistory) &&
    typeof tab.browserProfileId === 'string' &&
    tab.browserProfileId !== ''
  )
}

/** A malformed entry is dropped, never reopened unbound, which would mean Default. */
export function parseProfileTabs(raw: string): Record<string, ProfileTabsBucket> {
  let parsed: unknown

  try {
    parsed = JSON.parse(raw)
  } catch {
    return {}
  }
  const { version, buckets } = (parsed ?? {}) as { version?: unknown; buckets?: unknown }

  if (version !== 1 || !buckets || typeof buckets !== 'object') return {}
  const result: Record<string, ProfileTabsBucket> = {}

  const entries = Object.entries(buckets as Record<string, Partial<ProfileTabsBucket> | null>)

  for (const [key, bucket] of entries) {
    const tabs = bucket && Array.isArray(bucket.tabs) ? bucket.tabs.filter(isProfileTabEntry) : []

    if (!bucket || tabs.length === 0) continue
    result[key] = {
      activeIndex: Number.isInteger(bucket.activeIndex) ? bucket.activeIndex! : 0,
      tabs: tabs.toSorted((a, b) => a.index - b.index),
    }
  }

  return result
}

export function withProfileTabs(
  defaults: PersistedWorkspaceBySession,
  profileTabs: Record<string, ProfileTabsBucket>,
): PersistedWorkspaceBySession {
  const result = { ...defaults }

  for (const [key, bucket] of Object.entries(profileTabs)) {
    const tabs = key in defaults ? [...defaults[key].tabs] : []

    for (const { index, tab } of bucket.tabs) tabs.splice(Math.min(index, tabs.length), 0, tab)
    result[key] = { tabs, activeIndex: Math.min(Math.max(0, bucket.activeIndex), tabs.length - 1) }
  }

  return result
}
