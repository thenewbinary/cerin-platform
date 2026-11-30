import { ArrowUpRight } from 'lucide-react'

import { AgentAvatar } from '../../components/agent/AgentAvatar.tsx'
import { t } from '../../i18n/index.ts'

import { homeTime, ownerName, whenLabel } from './businessHomeFormat.ts'

import type { HomeOwner, HomeUpcoming } from './businessHomeUpcoming.ts'

export function OwnerMark({ owner }: { owner: HomeOwner }) {
  return owner.kind === 'bot' || owner.kind === 'conversation' ? (
    <AgentAvatar
      agentId={owner.row.sessionId}
      avatar={owner.row.avatar}
      avatarBackground={owner.row.avatarBackground}
      provider={owner.row.agentRuntime}
      size={20}
      showBadge={false}
    />
  ) : (
    <i className="business-home-owner-dot" data-owner={owner.kind} aria-hidden />
  )
}

export function UpcomingDetail({
  item,
  onOpen,
}: {
  item: HomeUpcoming
  onOpen: (id: string) => void
}) {
  const trigger = item.trigger
  const lastRun = trigger?.lastFiredAt ?? trigger?.lastRunAt

  return (
    <div className="business-home-details">
      <dl>
        <dt>{item.source === 'calendar' ? t('Your calendar') : t('Bot schedule')}</dt>
        <dd>{whenLabel(item)}</dd>
        <dt>{t('Owner')}</dt>
        <dd>{ownerName(item.owner)}</dd>
        {item.event && (
          <>
            <dt>{t('Account')}</dt>
            <dd>{item.event.account}</dd>
          </>
        )}
        {trigger && (
          <>
            <dt>{t('Schedule')}</dt>
            <dd>
              {trigger.scheduleDescription ?? trigger.cronExpression ?? '—'}
              {trigger.timeZone ? ` · ${trigger.timeZone}` : ''}
            </dd>
            {lastRun && (
              <>
                <dt>{t('Last run')}</dt>
                <dd>{homeTime(lastRun, true)}</dd>
              </>
            )}
            {trigger.missedRunAt && (
              <>
                <dt>{t('Missed run')}</dt>
                <dd>{homeTime(trigger.missedRunAt, true)}</dd>
              </>
            )}
          </>
        )}
      </dl>
      {item.source === 'schedule' &&
        (item.sessionId ? (
          <button type="button" onClick={() => onOpen(item.sessionId!)}>
            {t('Open conversation')} <ArrowUpRight size={14} />
          </button>
        ) : (
          <p>{t('No conversation is linked to this schedule.')}</p>
        ))}
      {item.event?.url && (
        <a href={item.event.url} target="_blank" rel="noreferrer">
          {t('Open in Google Calendar')} ↗
        </a>
      )}
    </div>
  )
}
