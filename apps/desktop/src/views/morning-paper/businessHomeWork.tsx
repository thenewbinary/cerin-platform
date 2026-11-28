import { ArrowUpRight, Circle } from 'lucide-react'
import { useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar.tsx'
import { relativeTimeFromNow } from '../../components/agent/panel/textUtils.ts'
import { Modal } from '../../components/Modal.tsx'
import { t } from '../../i18n/index.ts'
import { botAbove } from '../inbox/inboxItems.ts'

import { HomeCard } from './businessHomeCards.tsx'
import { homeWorkState, nextHomeTriggers } from './businessHomeModel.ts'

import type { HomeCalendarEvent, HomeCalendarReading } from './homeCalendarTypes.ts'
import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

export function HomeWork({
  rows,
  runtimeStates,
  isBot,
  onOpen,
  failed,
}: {
  rows: readonly AgentConversation[]
  runtimeStates: ReadonlyMap<string, RuntimeExecution>
  isBot: (row: AgentConversation) => boolean
  onOpen: (id: string) => void
  failed: boolean
}) {
  const tasks = rows.filter((row) => !row.archivedAt && row.kind !== 'channel' && !isBot(row))
  const byId = new Map(rows.map((row) => [row.sessionId, row]))
  const groups = [
    { name: t('In progress'), states: ['running', 'waiting', 'attention'] },
    { name: t('Recent replies'), states: ['recent'] },
  ]

  return (
    <HomeCard title={t('Work in motion')}>
      {failed ? (
        <p role="status" className="business-home-note">
          {t('Task status could not refresh. Open a task to check its current state.')}
        </p>
      ) : null}
      <div className="business-home-work-lanes">
        {groups.map((group) => {
          const selected = tasks
            .filter((row) =>
              group.states.includes(homeWorkState(row, runtimeStates.get(row.sessionId))),
            )
            .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt))

          return (
            <div key={group.name}>
              <h3>
                {group.name}
                <span>{selected.length}</span>
              </h3>
              {selected.length === 0 && (
                <p className="business-home-note">{t('Nothing here right now.')}</p>
              )}
              {selected.slice(0, 4).map((row) => {
                const bot = botAbove(row, byId, isBot) ?? row
                const status = homeWorkState(row, runtimeStates.get(row.sessionId))

                return (
                  <button
                    type="button"
                    className="business-home-task"
                    key={row.sessionId}
                    onClick={() => onOpen(row.sessionId)}
                  >
                    <AgentAvatar
                      agentId={bot.sessionId}
                      avatar={bot.avatar}
                      avatarBackground={bot.avatarBackground}
                      provider={bot.agentRuntime}
                      size={32}
                      showBadge={false}
                    />
                    <span>
                      <strong>{row.title || t('Untitled task')}</strong>
                      <small>
                        {status === 'recent'
                          ? relativeTimeFromNow(row.lastActiveAt)
                          : status === 'waiting'
                            ? t('Needs your input')
                            : status === 'attention'
                              ? t('Needs attention')
                              : bot === row
                                ? t('Working')
                                : bot.title}
                      </small>
                    </span>
                    <ArrowUpRight aria-hidden size={13} />
                  </button>
                )
              })}
              {selected.length > 4 && (
                <details className="business-home-more">
                  <summary>
                    {t('Show all')} ({selected.length})
                  </summary>
                  {selected.slice(4).map((row) => (
                    <button type="button" key={row.sessionId} onClick={() => onOpen(row.sessionId)}>
                      {row.title}
                    </button>
                  ))}
                </details>
              )}
            </div>
          )
        })}
      </div>
    </HomeCard>
  )
}

export function HomeNext({
  triggers,
  calendar,
  now,
  failed,
  calendarFailed,
  loading,
  onOpen,
  onSetup,
}: {
  triggers: readonly AgentTrigger[]
  calendar?: HomeCalendarReading
  now: number
  failed: boolean
  calendarFailed: boolean
  loading: boolean
  onOpen: (id: string) => void
  onSetup: () => void
}) {
  const [selected, setSelected] = useState<HomeCalendarEvent | null>(null)
  const upcoming = [
    ...nextHomeTriggers(triggers, now).map((trigger) => ({
      id: trigger.id,
      title: trigger.name,
      start: trigger.nextRunAt!,
      allDay: false,
      open: () => (trigger.targetSessionId ? onOpen(trigger.targetSessionId) : onSetup()),
    })),
    ...(calendar?.sources ?? []).flatMap((source) =>
      source.state === 'current'
        ? source.events.map((event) => ({
            id: `${source.id}:${event.id}`,
            title: event.title,
            start: event.allDay ? `${event.start}T12:00:00` : event.start,
            allDay: event.allDay,
            open: () => setSelected(event),
          }))
        : [],
    ),
  ].sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  const sourceFailed =
    failed || calendarFailed || calendar?.sources.some((source) => source.state === 'failed')

  return (
    <>
      <HomeCard
        title={t('Up next')}
        subtitle={Intl.DateTimeFormat().resolvedOptions().timeZone}
        footer={
          <button type="button" onClick={onSetup}>
            {t('Manage bot schedules')} <ArrowUpRight size={12} />
          </button>
        }
      >
        <div className="business-home-schedule">
          {calendar?.hasMoreAccounts && (
            <p className="business-home-note">{t('Showing the first eight calendar accounts.')}</p>
          )}
          {sourceFailed && (
            <p role="status" className="business-home-note business-home-warning">
              {t('Some upcoming work could not refresh. Check Sources.')}
            </p>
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
              <button type="button" onClick={onSetup}>
                {t('Set up recurring work')} <ArrowUpRight size={12} />
              </button>
            </div>
          ) : (
            upcoming.slice(0, 5).map((event) => (
              <button type="button" key={event.id} onClick={event.open}>
                <time dateTime={event.start}>
                  {new Date(event.start).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    ...(event.allDay ? {} : { hour: 'numeric', minute: '2-digit' }),
                  })}
                  {event.allDay ? ` · ${t('All day')}` : ''}
                </time>
                <span className="business-home-schedule-line">
                  <Circle size={9} fill="currentColor" />
                </span>
                <strong>{event.title}</strong>
                <ArrowUpRight size={13} />
              </button>
            ))
          )}
        </div>
      </HomeCard>
      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.title ?? t('Calendar event')}
      >
        {selected && (
          <div className="business-home-details">
            <p>{selected.account}</p>
            <p>
              {selected.allDay
                ? `${selected.start} · ${t('All day')}`
                : new Date(selected.start).toLocaleString()}
            </p>
            {selected.url && (
              <a href={selected.url} target="_blank" rel="noreferrer">
                {t('Open in Google Calendar')} ↗
              </a>
            )}
          </div>
        )}
      </Modal>
    </>
  )
}
