import clsx from 'clsx'

import { MessageResponse } from '../../components/agent/MessageResponse'

import { briefTone, safeHref, TONE_CLASSES } from './outputFormat'
import { ExternalLink, Pill } from './Pill'

import type { DashboardPanelOutput } from '../schema'
import type { ReactNode } from 'react'

type Output = Extract<DashboardPanelOutput, { kind: 'brief' }>

// The main window forwards every _blank navigation to shell.openExternal, so a
// Bot's brief must not be able to smuggle javascript:/file:/custom schemes.
function renderSafeLink(href: string, children: ReactNode): ReactNode | null {
  return /^(https?:|mailto:)/i.test(href) ? null : <>{children}</>
}

/** A Bot's written report: the headline, a strip of key numbers, the prose, and where it looked. */
export function BriefView({ output }: { output: Output }) {
  const highlights = output.highlights ?? []
  const sources = output.sources ?? []

  return (
    <div className="@container flex flex-col gap-3 px-1 py-1">
      {output.headline && (
        <p className="text-[15px] font-semibold leading-snug text-main">{output.headline}</p>
      )}
      {highlights.length > 0 && (
        <dl className="grid grid-cols-2 gap-2 @md:grid-cols-4">
          {highlights.map((h, i) => {
            const tone = briefTone(h.tone)

            return (
              <div
                key={`${h.label}-${String(i)}`}
                className="rounded-md border border-line-control bg-surface-sheet px-2.5 py-2"
              >
                <dt className="truncate text-[11px] text-tertiary">{h.label}</dt>
                <dd
                  className={clsx(
                    'truncate text-[15px] font-semibold tabular-nums',
                    TONE_CLASSES[tone].text,
                  )}
                >
                  {h.value}
                </dd>
              </div>
            )
          })}
        </dl>
      )}
      {output.bodyMarkdown.trim() && (
        <MessageResponse
          className="text-[13px] leading-relaxed text-secondary"
          streaming={false}
          disableRawHtml
          renderLink={renderSafeLink}
        >
          {output.bodyMarkdown}
        </MessageResponse>
      )}
      {sources.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {sources.map((s, i) => (
            <ExternalLink
              key={`${s.label}-${String(i)}`}
              href={safeHref(s.url)}
              className="hover:opacity-80"
            >
              <Pill tone="muted" className="tabular-nums">
                {s.count === undefined ? s.label : `${s.label} · ${s.count.toLocaleString()}`}
              </Pill>
            </ExternalLink>
          ))}
        </div>
      )}
    </div>
  )
}
