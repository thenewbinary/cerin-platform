import { ArrowUpRight } from 'lucide-react'
import { useRef, useState } from 'react'

import { Modal } from '../../components/Modal.tsx'
import { t } from '../../i18n/index.ts'
import { botAbove } from '../inbox/inboxItems.ts'

import { HomeCard } from './businessHomeCards.tsx'
import { homeTime, ownerName, whenLabel } from './businessHomeFormat.ts'
import { homeUpcoming } from './businessHomeUpcoming.ts'
import { OwnerMark, UpcomingDetail } from './businessHomeUpcomingDetail.tsx'

import type { HomeOwner, HomeUpcoming } from './businessHomeUpcoming.ts'
import type { HomeCalendarReading } from './homeCalendarTypes.ts'
import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { KeyboardEvent } from 'react'

const LANES = 4
const DAY = 24 * 60 * 60_000

export function HomeNext({
  triggers,
  calendar,
  rows,
  isBot,
  now,
  failed,
  calendarFailed,
  loading,
  checkedAt,
  onOpen,
  onSetup,
}: {
  triggers: readonly AgentTrigger[]
  calendar?: HomeCalendarReading
  rows: readonly AgentConversation[]
  isBot: (row: AgentConversation) => boolean
  now: number
  failed: boolean
  calendarFailed: boolean
  loading: boolean
  /** The older of the schedule and calendar reads; null before both answered. */
  checkedAt: number | null
  onOpen: (id: string) => void
  onSetup: () => void
}) {
  const [selected, setSelected] = useState<HomeUpcoming | null>(null)
  const [tip, setTip] = useState<string | null>(null)
  const points = useRef(new Map<string, HTMLButtonElement>())
  const byId = new Map(rows.map((row) => [row.sessionId, row]))
  const ownerOf = (sessionId: string | undefined): HomeOwner => {
    const row = sessionId ? byId.get(sessionId) : undefined

    if (!row) return { kind: 'unknown' }
    const bot = isBot(row) ? row : botAbove(row, byId, isBot)

    return bot
      ? { kind: 'bot', id: bot.sessionId, name: bot.title, row: bot }
      : { kind: 'conversation', id: row.sessionId, name: row.title, row }
  }
  const upcoming = homeUpcoming(triggers, calendar, ownerOf, now)
  const sourceFailed =
    failed || calendarFailed || calendar?.sources.some((source) => source.state === 'failed')
  // The timeline spans at least a day and at most the week the sources cover.
  const end = Math.max(
    now + DAY,
    Math.min(now + 7 * DAY, upcoming.length ? upcoming[upcoming.length - 1].start : 0),
  )
  const inWindow = upcoming.filter((item) => item.start <= end)
  const laneKeys = [...new Set(inWindow.map((item) => item.ownerKey))]
  const lanes = laneKeys.slice(0, LANES).map((key) => ({
    key,
    owner: inWindow.find((item) => item.ownerKey === key)!.owner,
    items: inWindow.filter((item) => item.ownerKey === key),
  }))
  const plotted = lanes.flatMap((lane) => lane.items).sort((a, b) => a.start - b.start)
  const position = (at: number) => Math.max(0, Math.min(100, ((at - now) / (end - now)) * 100))
  const span = end - now
  const ticks = Array.from({ length: 4 }, (_, i) => now + (span * (i + 1)) / 4)
  const describe = (item: HomeUpcoming) =>
    `${whenLabel(item)} · ${item.title} · ${ownerName(item.owner)} · ${
      item.source === 'calendar' ? t('Your calendar') : t('Bot schedule')
    }`
  const onKey = (event: KeyboardEvent<HTMLButtonElement>, item: HomeUpcoming) => {
    const index = plotted.indexOf(item)
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0

    if (event.key === 'Escape' && tip) {
      setTip(null)
      event.stopPropagation()
      event.preventDefault()

      return
    }
    if (!step) return
    event.preventDefault()
    const next = plotted[Math.max(0, Math.min(plotted.length - 1, index + step))]

    points.current.get(next.id)?.focus()
  }
  const overflow = upcoming.length - plotted.length

  return (
    <>
      <HomeCard
        title={t('Up next')}
        subtitle={Intl.DateTimeFormat().resolvedOptions().timeZone}
        labelledBy="business-home-next"
        footer={
          <>
            <span>{t('Calendar + bot schedules')}</span>
            <span>
              {sourceFailed
                ? t('Some upcoming work could not refresh. Check Sources.')
                : checkedAt
                  ? `${t('Checked')} ${homeTime(checkedAt)}`
                  : '—'}
            </span>
          </>
        }
      >
        {calendar?.hasMoreAccounts && (
          <p className="business-home-note">{t('Showing the first eight calendar accounts.')}</p>
        )}
        {loading ? (
          <p role="status" className="business-home-note">
            {t('Loading…')}
          </p>
        ) : upcoming.length === 0 ? (
          <div className="business-home-note">
            {sourceFailed
              ? t('Upcoming work is unavailable.')
              : t('No upcoming work in the connected sources.')}
            {!failed && (
              <button type="button" onClick={onSetup}>
                {t('Set up recurring work')} <ArrowUpRight size={12} />
              </button>
            )}
          </div>
        ) : (
          <>
            <div
              className="business-home-timeline"
              role="group"
              aria-label={`${t('Up next')}. ${t('Use the arrow keys to move between items.')}`}
            >
              {lanes.map((lane) => (
                <div className="business-home-lane" key={lane.key}>
                  <span className="business-home-lane-owner">
                    <OwnerMark owner={lane.owner} />
                    <span>{ownerName(lane.owner)}</span>
                  </span>
                  <span className="business-home-lane-track">
                    {lane.items.map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        ref={(el) => {
                          if (el) points.current.set(item.id, el)
                          else points.current.delete(item.id)
                        }}
                        className="business-home-event"
                        data-source={item.source}
                        style={{ left: `${String(position(item.start))}%` }}
                        tabIndex={item === plotted[0] ? 0 : -1}
                        aria-label={describe(item)}
                        aria-describedby={tip === item.id ? `${item.id}-tip` : undefined}
                        onFocus={() => setTip(item.id)}
                        onBlur={() => setTip((current) => (current === item.id ? null : current))}
                        onPointerEnter={() => setTip(item.id)}
                        onPointerLeave={() => {
                          if (!points.current.get(item.id)?.matches(':focus')) setTip(null)
                        }}
                        onKeyDown={(event) => onKey(event, item)}
                        onClick={() => setSelected(item)}
                      >
                        <i aria-hidden />
                        {tip === item.id && (
                          <span
                            role="tooltip"
                            id={`${item.id}-tip`}
                            className="business-home-tooltip"
                          >
                            <strong>{whenLabel(item)}</strong>
                            <span>{item.title}</span>
                          </span>
                        )}
                      </button>
                    ))}
                  </span>
                </div>
              ))}
              <div className="business-home-lane business-home-lane-axis" aria-hidden>
                <span />
                <span className="business-home-lane-track">
                  {ticks.map((at) => (
                    <small key={at} style={{ left: `${String(position(at))}%` }}>
                      {span > 2 * DAY
                        ? new Date(at).toLocaleDateString(undefined, { weekday: 'short' })
                        : new Date(at).toLocaleTimeString(undefined, { hour: 'numeric' })}
                    </small>
                  ))}
                </span>
              </div>
            </div>
            <ol className="business-home-agenda">
              {upcoming.slice(0, 4).map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(item)}
                    aria-label={describe(item)}
                  >
                    <time dateTime={new Date(item.start).toISOString()}>{whenLabel(item)}</time>
                    <OwnerMark owner={item.owner} />
                    <strong>{item.title}</strong>
                    <ArrowUpRight aria-hidden size={13} />
                  </button>
                </li>
              ))}
            </ol>
            {(overflow > 0 || upcoming.length > 4) && (
              <details className="business-home-more">
                <summary>
                  {t('Show all')} ({upcoming.length})
                </summary>
                {upcoming.map((item) => (
                  <button type="button" key={item.id} onClick={() => setSelected(item)}>
                    {whenLabel(item)} · {item.title} · {ownerName(item.owner)}
                  </button>
                ))}
              </details>
            )}
          </>
        )}
      </HomeCard>
      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.title ?? t('Up next')}
      >
        {selected && (
          <UpcomingDetail
            item={selected}
            onOpen={(id) => {
              setSelected(null)
              onOpen(id)
            }}
          />
        )}
      </Modal>
    </>
  )
}
