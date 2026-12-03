// Pure formatting for the agent-reported panel outputs (status lists, feeds,
// briefs): kept apart from the views so they are testable without a DOM.

import { t } from '../../i18n/index.ts'

import type { DashboardBriefTone, DashboardStatusListItem } from '../schema'

/** A table entry by key, never one inherited from Object.prototype ('constructor', '__proto__'). */
const own = <T>(table: Record<string, T>, key: string): T | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined

const FORMAT_LABELS: Record<string, () => string> = {
  reel: () => t('Reel'),
  tiktok: () => 'TikTok',
  short: () => t('Short'),
  carousel: () => t('Carousel'),
  thread: () => t('Thread'),
  post: () => t('Post'),
  story: () => t('Story'),
  newsletter: () => t('Newsletter'),
  article: () => t('Article'),
  video: () => t('Video'),
  poll: () => t('Poll'),
}

/** A post's format in the app's language: "Carousel", not `carousel`. Unknown formats keep their own words. */
export const formatLabel = (format: string) =>
  own(FORMAT_LABELS, format.toLowerCase())?.() ?? format

/** Only web links leave the app: the main window hands every _blank navigation
 *  to shell.openExternal, so a reported URL must not carry another scheme. */
export function safeHref(url: string | undefined | null): string | null {
  if (!url) return null

  return /^https?:\/\//i.test(url.trim()) ? url.trim() : null
}

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'attention' | 'muted'

/** Text, background and dot classes per tone, on the design tokens. */
export const TONE_CLASSES: Record<Tone, { pill: string; dot: string; text: string }> = {
  neutral: {
    pill: 'bg-state-selected text-secondary',
    dot: 'bg-action-primary',
    text: 'text-main',
  },
  success: {
    pill: 'bg-status-success/10 text-status-success',
    dot: 'bg-status-success',
    text: 'text-status-success',
  },
  warning: {
    pill: 'bg-status-warning/10 text-status-warning',
    dot: 'bg-status-warning',
    text: 'text-status-warning',
  },
  danger: {
    pill: 'bg-status-danger/10 text-status-danger',
    dot: 'bg-status-danger',
    text: 'text-status-danger',
  },
  attention: {
    pill: 'bg-status-attention/10 text-status-attention',
    dot: 'bg-status-attention',
    text: 'text-status-attention',
  },
  muted: { pill: 'bg-surface-sunken text-tertiary', dot: 'bg-line-control', text: 'text-tertiary' },
}

export function statusListTone(status: DashboardStatusListItem['status']): Tone {
  if (status === 'ok') return 'success'
  if (status === 'warn') return 'warning'
  if (status === 'error') return 'danger'

  return 'muted'
}

export function statusListLabel(status: DashboardStatusListItem['status']): string {
  if (status === 'ok') return t('OK')
  if (status === 'warn') return t('Needs attention')
  if (status === 'error') return t('Failing')

  return t('Pending')
}

export function briefTone(tone: DashboardBriefTone | undefined): Tone {
  if (tone === 'positive') return 'success'
  if (tone === 'warn') return 'warning'
  if (tone === 'negative') return 'danger'

  return 'neutral'
}

const PLATFORMS: Record<string, string> = {
  x: 'X',
  twitter: 'X',
  instagram: 'Instagram',
  ig: 'Instagram',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  yt: 'YouTube',
  threads: 'Threads',
  bluesky: 'Bluesky',
  bsky: 'Bluesky',
  substack: 'Substack',
  reddit: 'Reddit',
  pinterest: 'Pinterest',
  facebook: 'Facebook',
  producthunt: 'Product Hunt',
}

/** A channel as people name it: "twitter" and "x" are both X. Unknown channels keep their own words. */
export function platformLabel(channel: string | undefined): string | null {
  const raw = channel?.trim()

  if (!raw) return null

  return own(PLATFORMS, raw.toLowerCase().replace(/[\s_-]/g, '')) ?? raw
}

const FEED_STATUSES: Record<string, { label: () => string; tone: Tone }> = {
  pending_approval: { label: () => t('Needs sign-off'), tone: 'attention' },
  needs_sign_off: { label: () => t('Needs sign-off'), tone: 'attention' },
  scheduled: { label: () => t('Scheduled'), tone: 'neutral' },
  published: { label: () => t('Published'), tone: 'success' },
  draft: { label: () => t('Draft'), tone: 'muted' },
  failed: { label: () => t('Failed'), tone: 'danger' },
}

/** Whether a feed item waits on someone's sign-off before it can be scheduled. */
export function needsSignOff(status: string | undefined): boolean {
  const raw = status?.trim().toLowerCase()

  return raw === 'pending_approval' || raw === 'needs_sign_off'
}

/** A feed item's status pill; an unknown status reads as its own words, sentence-cased. */
export function feedStatus(status: string | undefined): { label: string; tone: Tone } | null {
  const raw = status?.trim()

  if (!raw) return null
  const known = own(FEED_STATUSES, raw.toLowerCase())

  if (known) return { label: known.label(), tone: known.tone }
  const words = raw.replace(/[_-]+/g, ' ')

  return { label: words.charAt(0).toUpperCase() + words.slice(1), tone: 'neutral' }
}

export function validDate(iso: string | undefined): Date | null {
  if (!iso) return null
  const date = new Date(iso)

  return Number.isFinite(date.getTime()) ? date : null
}

/** A short absolute stamp for dense rows: "Dec 4, 3:05 PM". */
export function shortStamp(iso: string | undefined): string | null {
  const date = validDate(iso)

  return date
    ? date.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : null
}

/** Compact counts (1.2K) for metric values; text values pass through. */
export function formatMetric(value: string | number): string {
  return typeof value === 'number'
    ? value.toLocaleString(undefined, { notation: 'compact', maximumFractionDigits: 1 })
    : value
}

/** The metric entries a card shows, in the order reported, at most `max`. */
export function metricEntries(
  metrics: Record<string, string | number> | undefined,
  max = 4,
): { key: string; label: string; value: string }[] {
  return Object.entries(metrics ?? {})
    .slice(0, max)
    .map(([key, value]) => ({
      key,
      label: key.replace(/[_-]+/g, ' '),
      value: formatMetric(value),
    }))
}

/** Calendar order: soonest first, undated items last in their reported order. */
export function byScheduledTime<T extends { scheduledAt?: string; publishedAt?: string }>(
  items: T[],
): T[] {
  const at = (item: T) => validDate(item.scheduledAt ?? item.publishedAt)?.getTime() ?? Infinity

  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => at(a.item) - at(b.item) || a.index - b.index)
    .map(({ item }) => item)
}
