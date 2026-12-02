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

type Highlight = NonNullable<Output['highlights']>[number]

/**
 * Three or more numbers as an open strip: no boxes, 30px figures, and short
 * rules between groups once the panel is wide enough to hold them in a row.
 */
function KpiStrip({ highlights }: { highlights: Highlight[] }) {
  return (
    <dl className="grid grid-cols-2 gap-y-3 @2xl:flex">
      {highlights.map((h, i) => (
        <div
          key={`${h.label}-${String(i)}`}
          className="relative flex min-h-[88px] min-w-0 flex-col justify-center gap-2 pr-4 @2xl:flex-1 @2xl:px-5 @2xl:first:pl-0"
        >
          {i > 0 && (
            <span
              aria-hidden
              className="absolute left-0 top-1/2 hidden h-8 w-px -translate-y-1/2 bg-line-control @2xl:block"
            />
          )}
          <dt className="truncate text-[12px] text-tertiary">{h.label}</dt>
          <dd
            className={clsx(
              'truncate text-[30px] font-medium leading-none tabular-nums',
              TONE_CLASSES[briefTone(h.tone)].text,
            )}
          >
            {h.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** A Bot's written report: the headline, its key numbers, the prose, and where it looked. */
export function BriefView({ output }: { output: Output }) {
  const highlights = output.highlights ?? []
  const sources = output.sources ?? []

  return (
    <div className="@container flex flex-col gap-3 px-1 py-1">
      {output.headline && (
        <p className="text-[15px] font-semibold leading-snug text-main">{output.headline}</p>
      )}
      {highlights.length >= 3 ? (
        <KpiStrip highlights={highlights} />
      ) : (
        highlights.length > 0 && (
          <dl className="grid grid-cols-2 gap-2 @md:grid-cols-4">
            {highlights.map((h, i) => (
              <div
                key={`${h.label}-${String(i)}`}
                className="rounded-md bg-surface-sunken/50 px-2.5 py-2"
              >
                <dt className="truncate text-[11px] text-tertiary">{h.label}</dt>
                <dd
                  className={clsx(
                    'truncate text-[15px] font-semibold tabular-nums',
                    TONE_CLASSES[briefTone(h.tone)].text,
                  )}
                >
                  {h.value}
                </dd>
              </div>
            ))}
          </dl>
        )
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
