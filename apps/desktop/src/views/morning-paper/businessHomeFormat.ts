import { t } from '../../i18n/index.ts'

import type { HomeSource } from './businessHomeSources.ts'
import type { HomeOwner, HomeUpcoming } from './businessHomeUpcoming.ts'

type Value = string | number | null

/** A time of day, with the date once it is no longer from today. */
export function homeTime(at: number | string | null | undefined, withDate = false) {
  if (at === null || at === undefined) return '—'
  const date = new Date(at)

  if (Number.isNaN(date.getTime())) return '—'

  return withDate || Date.now() - date.getTime() > 20 * 60 * 60_000
    ? date.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

export function homeNumber(value: Value | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)))
    return Number(value)

  return null
}

/** Dates read as a short local date; anything else is shown as written. */
export function homeXLabel(value: Value | undefined, long = false): string {
  if (value === null || value === undefined) return '—'
  const text = String(value)
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  const date = day
    ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]))
    : /^\d{4}-\d{2}-\d{2}T/.test(text)
      ? new Date(text)
      : null

  if (!date || Number.isNaN(date.getTime())) return text

  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(long ? { weekday: 'short' } : {}),
  })
}

export function homeSourceName(source: HomeSource) {
  switch (source.kind) {
    case 'dashboards':
      return t('Business dashboards')
    case 'hetzner':
      return source.name ? `Hetzner · ${source.name}` : t('Team connections')
    case 'monitoring':
      return t('Monitoring')
    case 'tasks':
      return t('Tasks')
    case 'decisions':
      return t('Decisions')
    case 'activity':
      return t('Activity')
    case 'schedules':
      return t('Schedules')
    case 'calendar':
      return t('Calendar')
    case 'dashboard':
    case 'panel':
    case 'monitoring-provider':
    case 'calendar-account':
      return source.name
  }
}

export function whenLabel(item: HomeUpcoming) {
  return item.allDay
    ? `${new Date(item.start).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · ${t('All day')}`
    : new Date(item.start).toLocaleString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
}

export function ownerName(owner: HomeOwner) {
  return owner.kind === 'you'
    ? t('You')
    : owner.kind === 'unknown'
      ? t('Owner unknown')
      : owner.name || t('Untitled task')
}
