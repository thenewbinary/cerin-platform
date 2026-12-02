import clsx from 'clsx'
import { GalleryHorizontal, Play } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'

import { formatDuration, isVideo } from './calendarModel'
import { platformLabel, safeHref } from './outputFormat'

import type { DashboardFeedItem } from '../schema'
import type { ReactNode } from 'react'

// Studio placeholder art for a post the Bot reported without a cover. Artwork,
// not chrome, so it keeps the same fixed colors in both themes.
const PLACEHOLDER_ART = [
  'from-[#2b2f3a] via-[#3d3550] to-[#6b4f7a]',
  'from-[#1f3a3a] via-[#2c5552] to-[#7a9a7e]',
  'from-[#3a2a22] via-[#6a4532] to-[#c08a5a]',
  'from-[#1e2a44] via-[#2f4a78] to-[#7aa0d0]',
  'from-[#3a1f2a] via-[#6a3046] to-[#d08a8a]',
]

function artFor(id: string): string {
  let hash = 0

  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0

  return PLACEHOLDER_ART[Math.abs(hash) % PLACEHOLDER_ART.length]
}

const FORMAT_LABELS: Record<NonNullable<DashboardFeedItem['format']>, () => string> = {
  reel: () => t('Reel'),
  tiktok: () => 'TikTok',
  short: () => t('Short'),
  carousel: () => t('Carousel'),
  thread: () => t('Thread'),
  post: () => t('Post'),
}

/** A dark pill over artwork: a duration, a slide count, a platform. */
function OverlayPill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={clsx(
        'absolute inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-md bg-black/70 px-1.5 text-[11px] font-medium tabular-nums text-white',
        className,
      )}
    >
      {children}
    </span>
  )
}

/** "0:34" with a play glyph for a video, "7 slides" for a carousel, or nothing. */
export function MediaMeta({ item, className }: { item: DashboardFeedItem; className: string }) {
  const duration = formatDuration(item.durationSec)

  if (duration)
    return (
      <OverlayPill className={className}>
        <Play aria-hidden className="size-2.5 fill-current" />
        {duration}
      </OverlayPill>
    )
  if (item.slideCount !== undefined)
    return (
      <OverlayPill className={className}>
        <GalleryHorizontal aria-hidden className="size-3" />
        {t('{n} slides', { n: item.slideCount })}
      </OverlayPill>
    )

  return null
}

export function PlatformBadge({ item, className }: { item: DashboardFeedItem; className: string }) {
  const label = platformLabel(item.channel)

  return label ? <OverlayPill className={className}>{label}</OverlayPill> : null
}

/**
 * A post's cover: the reported image, or studio art naming the format and the
 * hook when there is none (or it fails to load). Overlays go in `children`.
 */
export function MediaCover({
  item,
  className,
  compact = false,
  children,
}: {
  item: DashboardFeedItem
  className: string
  /** A small thumbnail: art without the hook text. */
  compact?: boolean
  children?: ReactNode
}) {
  const src = safeHref(item.mediaUrl)
  // Keyed by URL, so a new image gets its own try after an old one failed.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null)
  const format = item.format && FORMAT_LABELS[item.format]()

  return (
    <div className={clsx('relative overflow-hidden', className)}>
      {src && brokenUrl !== src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => setBrokenUrl(src)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div
          aria-hidden
          className={clsx(
            'flex h-full w-full flex-col bg-gradient-to-br text-white',
            artFor(item.id),
            compact ? 'items-center justify-center' : 'justify-end gap-1 p-2.5',
          )}
        >
          {compact ? (
            isVideo(item) && <Play className="size-3 fill-current opacity-80" />
          ) : (
            <>
              {format && (
                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] opacity-70">
                  {format}
                </span>
              )}
              <span className="line-clamp-4 text-[13px] font-semibold leading-snug [text-shadow:0_1px_2px_rgba(0,0,0,0.35)]">
                {item.title}
              </span>
            </>
          )}
        </div>
      )}
      {children}
    </div>
  )
}
