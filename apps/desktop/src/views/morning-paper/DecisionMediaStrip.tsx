import { Film, Image as ImageIcon, Play } from 'lucide-react'
import { useState } from 'react'

import type { DecisionMedia } from './decisionMedia.ts'

const THUMB =
  'h-14 shrink-0 rounded-md border border-line-control/60 bg-surface-sunken object-cover'

/** A draft's pictures and clips: HTTPS ones as small thumbnails, workspace files by name. */
export function DecisionMediaStrip({ media }: { media: readonly DecisionMedia[] }) {
  if (media.length === 0) return null

  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      {media.map((item) => (
        <MediaItem key={'url' in item ? item.url : item.path} item={item} />
      ))}
    </span>
  )
}

function MediaItem({ item }: { item: DecisionMedia }) {
  const [failed, setFailed] = useState(false)

  if (!('url' in item) || failed) return <MediaChip item={item} />
  if (item.kind === 'image') {
    return (
      <img
        src={item.url}
        alt={item.label}
        title={item.label}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${THUMB} w-20`}
      />
    )
  }

  return (
    <span className="relative inline-flex shrink-0" title={item.label}>
      <video
        src={item.url}
        aria-label={item.label}
        preload="metadata"
        muted
        playsInline
        onError={() => setFailed(true)}
        className={`${THUMB} w-24`}
      />
      <span
        aria-hidden
        className="absolute inset-0 m-auto inline-flex size-6 items-center justify-center rounded-full bg-surface-raised/85 text-main shadow-sm"
      >
        <Play className="size-3 translate-x-px" fill="currentColor" strokeWidth={0} />
      </span>
    </span>
  )
}

function MediaChip({ item }: { item: DecisionMedia }) {
  const Icon = item.kind === 'video' ? Film : ImageIcon

  return (
    <span
      title={'url' in item ? item.url : item.path}
      className="inline-flex h-7 min-w-0 max-w-44 items-center gap-1.5 rounded-full border border-line-control/70 bg-surface-sunken px-2.5 text-[11px] font-medium text-secondary"
    >
      <Icon aria-hidden className="size-3.5 shrink-0 text-tertiary" strokeWidth={1.6} />
      <span className="truncate">{item.label}</span>
    </span>
  )
}
