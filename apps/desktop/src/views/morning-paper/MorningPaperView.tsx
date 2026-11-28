import { ArrowUpRight, RefreshCw, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useAgentSessions } from '../../components/sidebar/agentSessions.ts'
import { useCurrentUser } from '../../hooks/useCurrentUser.ts'
import { t } from '../../i18n/index.ts'
import { isBotRow, useAgentAvatarPicks } from '../../lib/agentAvatarChoices.ts'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates.ts'
import { useInboxListing } from '../inbox/useInbox.ts'
import { useInboxQuestions } from '../inbox/useInboxQuestions.ts'

import { HomeCharts } from './businessHomeCharts.tsx'
import { HomeDetails } from './businessHomeDetails.tsx'
import { HomeNext, HomeWork } from './businessHomeWork.tsx'
import { firstName, greetingKey } from './morningPaperItems.ts'
import { useBusinessHome } from './useBusinessHome.ts'
import './businessHome.css'

import type { HomePeriod } from './businessHomeModel.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { DashboardViewRange } from '../../dashboards/schema.ts'

type Props = {
  teamId: string
  teamName?: string
  currentUserId: string
  onOpenConversation: (sessionId: string) => void
  onOpenConnectors: () => void
  onOpenDashboard: (id?: string, name?: string, range?: DashboardViewRange) => void
  onOpenAgentChat: (prompt: string, options?: { send?: boolean }) => void
}

export function MorningPaperView({
  teamId,
  teamName,
  currentUserId,
  onOpenConversation,
  onOpenConnectors,
  onOpenDashboard,
  onOpenAgentChat,
}: Props) {
  const [period, setPeriod] = useState<HomePeriod>('30d')
  const [now, setNow] = useState(Date.now)
  const [detail, setDetail] = useState<'sources' | 'activity' | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [prompt, setPrompt] = useState('')
  const user = useCurrentUser()
  const sessions = useAgentSessions(teamId)
  const inbox = useInboxListing(teamId)
  const questions = useInboxQuestions(teamId)
  const runtimeStates = useAgentRuntimeStates()
  const picks = useAgentAvatarPicks()
  const feed = useBusinessHome(teamId, currentUserId, period)
  const rows = sessions.data ?? []
  const isBot = (row: AgentConversation) => isBotRow(row, picks.get(row.sessionId))
  const tasks = rows.filter((row) => row.kind !== 'channel' && !row.archivedAt && !isBot(row))
  const activeDays = !feed.activity.isError && feed.activity.data ? feed.activity.data.days : []
  const name = firstName(user?.name) || firstName(user?.email) || teamName || t('Workspace')
  const greeting =
    greetingKey(new Date(now)) === 'morning'
      ? t('Good morning, {name}', { name })
      : greetingKey(new Date(now)) === 'afternoon'
        ? t('Good afternoon, {name}', { name })
        : t('Good evening, {name}', { name })
  const failedSources =
    [
      feed.connectors,
      feed.personal,
      feed.calendar,
      feed.monitoring,
      feed.triggers,
      feed.dashboards,
      ...feed.panels,
      ...feed.servers,
    ].filter((query) => query.isError).length +
    (feed.monitoring.data?.providerErrors.length ?? 0) +
    (feed.calendar.data?.sources.filter((source) => source.state === 'failed').length ?? 0)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)

    return () => clearInterval(timer)
  }, [])
  const refresh = () => {
    setRefreshing(true)
    void feed.refresh().finally(() => setRefreshing(false))
  }
  const setup = () =>
    onOpenAgentChat(
      t(
        'Help me set up recurring work for my bots. Review existing schedules first and ask what I want to monitor.',
      ),
      { send: false },
    )

  return (
    <div className="business-home selectable min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-main text-main">
      <main className="business-home-content">
        <header className="business-home-heading">
          <div>
            <h1>{greeting}</h1>
            <p>
              {new Date(now).toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
              })}
            </p>
          </div>
          <div className="business-home-controls">
            <select
              aria-label={t('Reporting period')}
              value={period}
              onChange={(event) => setPeriod(event.target.value as HomePeriod)}
            >
              <option value="30d">{t('30 days')}</option>
              <option value="7d">{t('7 days')}</option>
            </select>
            <button
              type="button"
              onClick={refresh}
              disabled={refreshing}
              aria-label={t('Refresh Home')}
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenAgentChat(
                  t(
                    'Give me a concise briefing using my connected sources and tasks: business health, decisions I need to make, work in progress, and what comes next. Cite sources and say when data is unavailable.',
                  ),
                  { send: false },
                )
              }
            >
              <Sparkles size={14} />
              {t('Briefing')}
            </button>
          </div>
        </header>
        <section className="business-home-attention" aria-label={t('What needs me?')}>
          <span>
            {t('Needs you')}{' '}
            <b>
              {inbox.isError ? '—' : questions === null ? '…' : questions.length + failedSources}
            </b>
          </span>
          {inbox.isError && <small role="status">{t('Decisions could not refresh.')}</small>}
          {(questions ?? []).slice(0, 3).map((row) => (
            <button
              type="button"
              key={row.request.id}
              title={row.request.question}
              onClick={() => onOpenConversation(row.conversation.sessionId)}
            >
              <span>{row.bot?.title ?? row.conversation.title}</span>
              <ArrowUpRight size={13} />
            </button>
          ))}
          {questions && questions.length > 3 && (
            <details>
              <summary>+{questions.length - 3}</summary>
              {questions.slice(3).map((row) => (
                <button
                  type="button"
                  key={row.request.id}
                  onClick={() => onOpenConversation(row.conversation.sessionId)}
                >
                  {row.request.question}
                </button>
              ))}
            </details>
          )}
          {failedSources > 0 && (
            <button type="button" onClick={() => setDetail('sources')}>
              {t('Check source access')}
              <ArrowUpRight size={13} />
            </button>
          )}
          {!inbox.isError && questions?.length === 0 && failedSources === 0 && (
            <small>{t('No decisions waiting on you.')}</small>
          )}
        </section>
        <HomeCharts
          feed={feed}
          sessions={sessions}
          tasks={tasks}
          runtimeStates={runtimeStates}
          activeDays={activeDays}
          period={period}
          now={now}
          onDetail={setDetail}
          onOpenDashboard={onOpenDashboard}
        />
        <div className="business-home-lower">
          <HomeWork
            rows={rows}
            runtimeStates={runtimeStates}
            isBot={isBot}
            onOpen={onOpenConversation}
            failed={sessions.isError}
          />
          <HomeNext
            calendar={feed.calendar.isError ? undefined : feed.calendar.data}
            calendarFailed={feed.calendar.isError}
            triggers={feed.triggers.isError ? [] : (feed.triggers.data ?? [])}
            now={now}
            failed={feed.triggers.isError}
            loading={feed.triggers.isPending || feed.calendar.isPending}
            onOpen={onOpenConversation}
            onSetup={setup}
          />
        </div>
        <div className="business-home-links">
          <button type="button" onClick={() => setDetail('sources')}>
            {t('Sources')}
            <span>{failedSources ? t('Needs attention') : t('View freshness')}</span>
            <ArrowUpRight size={13} />
          </button>
          <button type="button" onClick={() => onOpenDashboard()}>
            {t('All dashboards')}
            <ArrowUpRight size={13} />
          </button>
        </div>
        <form
          className="business-home-ask"
          onSubmit={(event) => {
            event.preventDefault()
            if (prompt.trim()) {
              onOpenAgentChat(prompt.trim(), { send: false })
              setPrompt('')
            }
          }}
        >
          <Sparkles aria-hidden size={18} />
          <input
            aria-label={t('Ask Cerin')}
            placeholder={t('Ask about your business, or give your team a goal…')}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
          />
          <button type="submit" aria-label={t('Open in chat')} disabled={!prompt.trim()}>
            <ArrowUpRight size={18} />
          </button>
        </form>
      </main>
      <HomeDetails
        feed={feed}
        activeDays={activeDays}
        teamId={teamId}
        detail={detail}
        onClose={() => setDetail(null)}
        onOpenConnectors={onOpenConnectors}
      />
    </div>
  )
}
