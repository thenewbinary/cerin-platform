import { ArrowUpRight } from 'lucide-react'

import { AgentAvatar } from '../../components/agent/AgentAvatar.tsx'
import { relativeTimeFromNow } from '../../components/agent/panel/textUtils.ts'
import { t } from '../../i18n/index.ts'
import { botAbove } from '../inbox/inboxItems.ts'

import { HomeCard } from './businessHomeCards.tsx'
import { homeTime } from './businessHomeFormat.ts'
import { homeWorkState } from './businessHomeModel.ts'

import type { HomeWorkState } from './businessHomeModel.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

const LANE_ROWS = 3

export function HomeWork({
  rows,
  runtimeStates,
  isBot,
  onOpen,
  failed,
  loading,
  checkedAt,
  now,
}: {
  rows: readonly AgentConversation[]
  runtimeStates: ReadonlyMap<string, RuntimeExecution>
  isBot: (row: AgentConversation) => boolean
  onOpen: (id: string) => void
  failed: boolean
  loading: boolean
  /** When the task list last answered; 0 when it never has. */
  checkedAt: number
  now: number
}) {
  const tasks = rows.filter((row) => !row.archivedAt && row.kind !== 'channel' && !isBot(row))
  const byId = new Map(rows.map((row) => [row.sessionId, row]))
  const state = new Map(
    tasks.map((row) => [row.sessionId, homeWorkState(row, runtimeStates.get(row.sessionId), now)]),
  )
  const names: Record<Exclude<HomeWorkState, 'idle'>, string> = {
    running: t('Working'),
    waiting: t('Needs input'),
    attention: t('Needs attention'),
    recent: t('Replied'),
  }
  const counts = (Object.keys(names) as (keyof typeof names)[]).map((key) => ({
    key,
    name: names[key],
    count: tasks.filter((row) => state.get(row.sessionId) === key).length,
  }))
  const lanes = [
    { name: t('In progress'), states: ['waiting', 'attention', 'running'] },
    { name: t('Replied · last 24 hours'), states: ['recent'] },
  ]
  const shown = counts.filter((group) => group.count > 0)

  return (
    <HomeCard
      title={t('Work in motion')}
      badge={t('Live')}
      labelledBy="business-home-work"
      className="business-home-card-work"
      footer={
        <>
          <span>{t('Live task status')}</span>
          <span>
            {failed
              ? checkedAt
                ? `${t('Refresh failed')} · ${t('Checked')} ${homeTime(checkedAt)}`
                : t('Refresh failed')
              : checkedAt
                ? `${t('Checked')} ${homeTime(checkedAt)}`
                : '—'}
          </span>
        </>
      }
    >
      {failed && (
        <p role="status" className="business-home-note business-home-warning">
          {t('Task status could not refresh. Open a task to check its current state.')}
        </p>
      )}
      {loading ? (
        <p role="status" className="business-home-note">
          {t('Loading…')}
        </p>
      ) : failed && !checkedAt ? null : (
        <>
          {shown.length > 0 && (
            <div
              className="business-home-stacked"
              role="img"
              aria-label={counts.map((g) => `${g.name}: ${String(g.count)}`).join(', ')}
            >
              {shown.map((g) => (
                <i
                  key={g.key}
                  data-status={g.key}
                  style={{ flex: g.count }}
                  title={`${g.name}: ${String(g.count)}`}
                />
              ))}
            </div>
          )}
          <dl className="business-home-work-legend">
            {counts.map((g) => (
              <div key={g.key} data-empty={g.count === 0 || undefined}>
                <dt>
                  <i aria-hidden data-status={g.key} />
                  {g.name}
                </dt>
                <dd>{g.count}</dd>
              </div>
            ))}
          </dl>
          <div className="business-home-work-lanes">
            {lanes.map((lane) => {
              const selected = tasks
                .filter((row) => lane.states.includes(state.get(row.sessionId)!))
                .sort(
                  (a, b) =>
                    lane.states.indexOf(state.get(a.sessionId)!) -
                      lane.states.indexOf(state.get(b.sessionId)!) ||
                    b.lastActiveAt.localeCompare(a.lastActiveAt),
                )

              return (
                <div key={lane.name}>
                  <h3>
                    {lane.name}
                    <span>{selected.length}</span>
                  </h3>
                  {selected.length === 0 && (
                    <p className="business-home-note">{t('Nothing here right now.')}</p>
                  )}
                  {selected.slice(0, LANE_ROWS).map((row) => {
                    const bot = botAbove(row, byId, isBot)
                    const status = state.get(row.sessionId)

                    return (
                      <button
                        type="button"
                        className="business-home-task"
                        key={row.sessionId}
                        data-status={status}
                        onClick={() => onOpen(row.sessionId)}
                      >
                        <AgentAvatar
                          agentId={(bot ?? row).sessionId}
                          avatar={(bot ?? row).avatar}
                          avatarBackground={(bot ?? row).avatarBackground}
                          provider={(bot ?? row).agentRuntime}
                          size={24}
                          showBadge={false}
                        />
                        <span className="business-home-task-text">
                          <strong>{row.title || t('Untitled task')}</strong>
                          <small>
                            {[
                              status === 'recent'
                                ? relativeTimeFromNow(row.lastActiveAt)
                                : status === 'waiting'
                                  ? t('Needs your input')
                                  : status === 'attention'
                                    ? t('Needs attention')
                                    : t('Working'),
                              bot?.title,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        </span>
                        <i aria-hidden className="business-home-task-state" data-status={status} />
                        <ArrowUpRight aria-hidden size={13} />
                      </button>
                    )
                  })}
                  {selected.length > LANE_ROWS && (
                    <details className="business-home-more">
                      <summary>
                        {t('Show all')} ({selected.length})
                      </summary>
                      {selected.slice(LANE_ROWS).map((row) => (
                        <button
                          type="button"
                          key={row.sessionId}
                          onClick={() => onOpen(row.sessionId)}
                        >
                          {row.title || t('Untitled task')}
                        </button>
                      ))}
                    </details>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </HomeCard>
  )
}
