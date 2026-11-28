import { ArrowUpRight, ChartNoAxesCombined } from 'lucide-react'

import { ChartPlot } from '../../components/ChartPlot.tsx'
import { PanelOutputView } from '../../dashboards/PanelOutputView.tsx'
import { t } from '../../i18n/index.ts'

import { homePanelState } from './businessHomeModel.ts'

import type { DashboardPanel } from '../../dashboards/schema.ts'
import type { ReactNode } from 'react'

export function HomeCard({
  title,
  subtitle,
  children,
  footer,
  action,
  actionLabel,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  action?: () => void
  actionLabel?: string
}) {
  return (
    <section className="business-home-card">
      <header>
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action && (
          <button
            type="button"
            className="business-home-icon"
            aria-label={actionLabel ?? title}
            onClick={action}
          >
            <ArrowUpRight size={16} />
          </button>
        )}
      </header>
      {children}
      {footer && <footer>{footer}</footer>}
    </section>
  )
}

export function HomeEmpty({
  children,
  action,
  label,
}: {
  children: ReactNode
  action?: () => void
  label?: string
}) {
  return (
    <div className="business-home-empty">
      <ChartNoAxesCombined aria-hidden size={25} strokeWidth={1.2} />
      <p>{children}</p>
      {action && (
        <button type="button" onClick={action}>
          {label ?? t('Connect a source')} <ArrowUpRight size={13} />
        </button>
      )}
    </div>
  )
}

export function HomePanel({
  panel,
  dashboardName,
  failed,
  now,
  onOpen,
}: {
  panel: DashboardPanel
  dashboardName: string
  failed: boolean
  now: number
  onOpen: () => void
}) {
  const reading = homePanelState(panel, now)
  const snapshot = failed ? null : reading.snapshot
  const output = snapshot?.output
  const stamp = snapshot?.finishedAt ?? snapshot?.executedAt

  return (
    <HomeCard
      title={panel.title}
      subtitle={reading.state === 'stale' ? t('Last checked over an hour ago') : undefined}
      action={onOpen}
      actionLabel={t('Open {name}', { name: panel.title })}
      footer={
        <>
          <button type="button" onClick={onOpen}>
            {dashboardName} <ArrowUpRight size={12} />
          </button>
          <span>
            {failed
              ? t('Refresh failed')
              : stamp
                ? new Date(stamp).toLocaleString()
                : t('Awaiting data')}
          </span>
        </>
      }
    >
      {output?.kind === 'chart' ? (
        <div className="business-home-plot">
          <ChartPlot payload={output} fill />
        </div>
      ) : output ? (
        <div className="business-home-output">
          <PanelOutputView output={output} />
        </div>
      ) : (
        <HomeEmpty action={onOpen} label={t('Open dashboard')}>
          {failed || reading.state === 'failed'
            ? t('Could not refresh this source. Open its dashboard to check access.')
            : reading.state === 'running'
              ? t('This source is refreshing.')
              : t('No verified data for this period yet.')}
        </HomeEmpty>
      )}
    </HomeCard>
  )
}
