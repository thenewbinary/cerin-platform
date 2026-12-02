import clsx from 'clsx'

import { TONE_CLASSES } from './outputFormat'

import type { Tone } from './outputFormat'
import type { ReactNode } from 'react'

/** A small rounded label: a platform, a status, a tag. */
export function Pill({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: Tone
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={clsx(
        'inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium',
        TONE_CLASSES[tone].pill,
        className,
      )}
    >
      {children}
    </span>
  )
}

/** An external link that leaves the app, or plain content when the URL is not a web link. */
export function ExternalLink({
  href,
  children,
  className,
}: {
  href: string | null
  children: ReactNode
  className?: string
}) {
  if (!href) return <>{children}</>

  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  )
}
