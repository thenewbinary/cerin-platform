import { useState } from 'react'

import { feedStatus, metricEntries, platformLabel, safeHref } from './outputFormat'
import { Pill } from './Pill'

import type { DashboardFeedItem } from '../schema'

export function PlatformPill({ channel }: { channel: string | undefined }) {
  const label = platformLabel(channel)

  return label ? <Pill>{label}</Pill> : null
}

export function StatusPill({ status }: { status: string | undefined }) {
  const pill = feedStatus(status)

  return pill ? <Pill tone={pill.tone}>{pill.label}</Pill> : null
}

/** The item's reported numbers in one quiet row: "1.2K likes · 87 comments". */
export function Metrics({ metrics, max }: { metrics: DashboardFeedItem['metrics']; max?: number }) {
  const entries = metricEntries(metrics, max)

  if (entries.length === 0) return null

  return (
    <dl className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px] text-tertiary">
      {entries.map((m) => (
        <div key={m.key} className="flex items-baseline gap-1">
          <dd className="font-medium tabular-nums text-secondary">{m.value}</dd>
          <dt>{m.label}</dt>
        </div>
      ))}
    </dl>
  )
}

/** A square media preview; a missing or broken image leaves no box behind. */
export function MediaThumb({ url, className }: { url: string | undefined; className: string }) {
  const src = safeHref(url)
  const [broken, setBroken] = useState(false)

  if (!src || broken) return null

  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      onError={() => setBroken(true)}
      className={`shrink-0 rounded-md border border-line-control bg-surface-sunken object-cover ${className}`}
    />
  )
}

export function Tags({ tags }: { tags: string[] | undefined }) {
  if (!tags?.length) return null

  return (
    <div className="flex flex-wrap gap-1">
      {tags.slice(0, 4).map((tag) => (
        <Pill key={tag} tone="muted">
          #{tag.replace(/^#/, '')}
        </Pill>
      ))}
    </div>
  )
}
