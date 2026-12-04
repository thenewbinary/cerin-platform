import { ArrowUpRight, RefreshCw, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useAgentSessions } from '../../components/sidebar/agentSessions.ts'
import { useCurrentUser } from '../../hooks/useCurrentUser.ts'
import { t } from '../../i18n/index.ts'
import { isBotRow, useAgentAvatarPicks } from '../../lib/agentAvatarChoices.ts'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates.ts'
import { answerInboxWithUndo } from '../inbox/answerInboxWithUndo.ts'
import { useInboxListing } from '../inbox/useInbox.ts'
import { useInboxQuestions } from '../inbox/useInboxQuestions.ts'

import { HomeAttention } from './businessHomeAttention.tsx'
import { HomeActivity } from './businessHomeActivity.tsx'
import { HomeBusiness } from './businessHomeCharts.tsx'
import { HomeDetails } from './businessHomeDetails.tsx'
import { homeSourceName } from './businessHomeFormat.ts'
import { HomeHealth } from './businessHomeHealth.tsx'
import { homeBriefingDraft, homeHasBusiness, homeStoredPeriod } from './businessHomeModel.ts'
import { HomeNext } from './businessHomeNext.tsx'
import { HOME_SCOPE_ALL } from './businessHomeScope.ts'
import { HomeScopeBar } from './businessHomeScopeBar.tsx'
import { HomePeriodControl } from './businessHomeSegmented.tsx'
import { homeOpenTarget, homeSources, oldestCheck } from './businessHomeSources.ts'
import { HomeWork } from './businessHomeWork.tsx'
import { firstName, greetingKey } from './morningPaperItems.ts'
import { useBusinessHome } from './useBusinessHome.ts'
import { useHomeScope } from './useHomeScope.ts'
import './businessHome.css'

import type { HomeDetail } from './businessHomeDetails.tsx'
import type { HomePeriod } from './businessHomeModel.ts'
import type { HomeSourceTarget } from './businessHomeSources.ts'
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
  onOpenHetznerAccount?: (accountId: string) => void
  onOpenMonitoring?: () => void
}

export function MorningPaperView({
  teamId,
  teamName,
  currentUserId,
  onOpenConversation,
  onOpenConnectors,
  onOpenDashboard,
  onOpenAgentChat,
  onOpenHetznerAccount,
  onOpenMonitoring,
}: Props) {
  const [period, setPeriod] = useState<HomePeriod>(homeStoredPeriod)
  const [now, setNow] = useState(Date.now)
  const [detail, setDetail] = useState<HomeDetail>(null)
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
  const scope = useHomeScope(teamId, rows, isBot)
  const activeDays = !feed.activity.isError && feed.activity.data ? feed.activity.data.days : []
  const name = firstName(user?.name) || firstName(user?.email) || teamName || t('Workspace')
  const greeting =
    greetingKey(new Date(now)) === 'morning'
      ? t('Good morning, {name}', { name })
      : greetingKey(new Date(now)) === 'afternoon'
        ? t('Good afternoon, {name}', { name })
        : t('Good evening, {name}', { name })
  const sources = homeSources({
    now,
    dashboards: feed.dashboards,
    details: feed.details,
    accounts: feed.accounts,
    servers: feed.servers,
    connectors: feed.connectors,
    monitoring: feed.monitoring,
    calendar: feed.calendar,
    triggers: feed.triggers,
    sessions,
    inbox,
    activity: feed.activity,
  })
  const problems = sources.filter((source) => source.state === 'failed')
  const leadsWithBusiness = homeHasBusiness(feed, now)
  const upcomingChecked = oldestCheck(
    sources.filter((source) => source.kind === 'schedules' || source.kind === 'calendar'),
  )

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)

    return () => clearInterval(timer)
  }, [])
  const refresh = () => {
    setRefreshing(true)
    void feed.refresh().finally(() => setRefreshing(false))
  }
  const openTarget = (target: HomeSourceTarget) =>
    homeOpenTarget(target, {
      period,
      onOpenDashboard,
      onOpenHetznerAccount,
      onOpenMonitoring,
      onOpenConnectors,
    })
  const briefing = () =>
    onOpenAgentChat(
      homeBriefingDraft({
        period,
        sources: sources
          .filter(
            (source) =>
              source.kind !== 'panel' &&
              source.kind !== 'dashboards' &&
              source.state !== 'failed' &&
              source.state !== 'loading',
          )
          .map(homeSourceName),
        unavailable: problems.map((source) =>
          source.parent ? `${source.parent} · ${homeSourceName(source)}` : homeSourceName(source),
        ),
        decisions: inbox.isError ? [] : (questions ?? []).map((row) => row.request.question),
        intro: (days) =>
          t(
            'Brief me on the last {days} days: how the business is doing, decisions I need to make, work in progress, and what is coming up. Cite the source for each point and say where data is missing.',
            { days },
          ),
        sourcesLine: (list) => t('Home could read these sources: {list}.', { list }),
        unavailableLine: (list) => t('These sources could not refresh: {list}.', { list }),
        decisionsLine: (list) => t('These decisions are waiting on me: {list}.', { list }),
      }),
      { send: false },
    )
  const setup = () =>
    onOpenAgentChat(
      t(
        'Help me set up recurring work for my bots. Review existing schedules first and ask what I want to monitor.',
      ),
      { send: false },
    )

  const business = (
    <HomeBusiness
      feed={feed}
      period={period}
      now={now}
      onOpenDashboard={onOpenDashboard}
      onOpenConnectors={onOpenConnectors}
    />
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
            <HomePeriodControl value={period} onChange={setPeriod} />
            <button
              type="button"
              onClick={refresh}
              disabled={refreshing}
              aria-label={t('Refresh Home')}
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            </button>
            <button type="button" onClick={briefing}>
              <Sparkles size={14} />
              {t('Briefing')}
            </button>
          </div>
        </header>
        <HomeScopeBar scopes={scope.scopes} value={scope.scopeId} onChange={scope.pick} />
        <HomeAttention
          questions={scope.questions(questions)}
          failed={inbox.isError}
          checkedAt={inbox.dataUpdatedAt}
          problems={problems.length}
          onOpen={onOpenConversation}
          onAnswer={(row, reply) => answerInboxWithUndo(teamId, row, reply)}
          onSources={() => setDetail({ kind: 'sources' })}
        />
        {leadsWithBusiness && business}
        <div className="business-home-primary">
          <HomeActivity
            activity={feed.activity}
            period={period}
            now={now}
            onDetail={(date) => setDetail({ kind: 'activity', date })}
            onSources={() => setDetail({ kind: 'sources' })}
            workspaceWide={scope.scopeId !== HOME_SCOPE_ALL}
          />
          <HomeWork
            rows={scope.rows}
            runtimeStates={runtimeStates}
            isBot={isBot}
            onOpen={onOpenConversation}
            failed={sessions.isError}
            loading={sessions.isPending}
            checkedAt={sessions.dataUpdatedAt}
            now={now}
          />
        </div>
        <div className="business-home-secondary">
          <HomeHealth
            feed={feed}
            sources={sources}
            onSources={() => setDetail({ kind: 'sources' })}
            onTarget={openTarget}
          />
          <HomeNext
            calendar={feed.calendar.isError ? undefined : feed.calendar.data}
            calendarFailed={feed.calendar.isError}
            triggers={scope.triggers(feed.triggers.isError ? [] : (feed.triggers.data ?? []))}
            rows={rows}
            isBot={isBot}
            now={now}
            failed={feed.triggers.isError}
            loading={feed.triggers.isPending || feed.calendar.isPending}
            checkedAt={upcomingChecked}
            onOpen={onOpenConversation}
            onSetup={setup}
          />
        </div>
        {!leadsWithBusiness && business}
        <div className="business-home-links">
          <button type="button" onClick={() => setDetail({ kind: 'sources' })}>
            {t('Sources')}
            <span>
              {problems.length
                ? t('{count} could not refresh', { count: String(problems.length) })
                : t('View freshness')}
            </span>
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
        sources={sources}
        activeDays={activeDays}
        teamId={teamId}
        detail={detail}
        onClose={() => setDetail(null)}
        onOpenConnectors={onOpenConnectors}
        onTarget={openTarget}
      />
    </div>
  )
}
