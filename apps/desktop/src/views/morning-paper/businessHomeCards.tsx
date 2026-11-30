import { ArrowUpRight, ChartNoAxesCombined } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import { HomeChart } from './businessHomeChart.tsx'
import { homeTime } from './businessHomeFormat.ts'

import type { HomeBusinessPanel } from './businessHomeModel.ts'
import type { ReactNode } from 'react'

export function HomeCard({
  title,
  subtitle,
  children,
  footer,
  action,
  actionLabel,
  className,
  labelledBy,
  badge,
  controls,
}: {
  title: string
  subtitle?: ReactNode
  children: ReactNode
  footer?: ReactNode
  action?: () => void
  actionLabel?: string
  className?: string
  labelledBy?: string
  /** A short tag beside the title, such as Live. */
  badge?: ReactNode
  /** Local view controls in the header; they never send or run anything. */
  controls?: ReactNode
}) {
  return (
    <section
      className={['business-home-card', className].filter(Boolean).join(' ')}
      aria-labelledby={labelledBy}
    >
      <header>
        <div>
          <h2 id={labelledBy}>
            {title}
            {badge && <span className="business-home-badge">{badge}</span>}
          </h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {(controls || action) && (
          <div className="business-home-card-tools">
            {controls}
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
          </div>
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
  compact = false,
}: {
  children: ReactNode
  action?: () => void
  label?: string
  compact?: boolean
}) {
  return (
    <div className={`business-home-empty${compact ? ' business-home-empty-compact' : ''}`}>
      {!compact && <ChartNoAxesCombined aria-hidden size={22} strokeWidth={1.2} />}
      <p>{children}</p>
      {action && (
        <button type="button" onClick={action}>
          {label ?? t('Connect a source')} <ArrowUpRight size={13} />
        </button>
      )}
    </div>
  )
}

function panelStamp(item: HomeBusinessPanel) {
  const snapshot = item.reading.snapshot

  return snapshot?.finishedAt ?? snapshot?.executedAt ?? null
}

/** A saved dashboard chart, read from its snapshot. A failed read never shows the older chart. */
export function HomePanel({ item, onOpen }: { item: HomeBusinessPanel; onOpen: () => void }) {
  const { panel, dashboard, reading } = item
  const output = reading.snapshot?.output
  const stamp = panelStamp(item)

  return (
    <HomeCard
      title={panel.title}
      subtitle={reading.state === 'stale' ? t('Last checked over an hour ago') : undefined}
      action={onOpen}
      actionLabel={t('Open {name}', { name: panel.title })}
      footer={
        <>
          <button type="button" onClick={onOpen}>
            {dashboard.name} <ArrowUpRight size={12} />
          </button>
          <span>
            {reading.state === 'failed'
              ? t('Refresh failed')
              : stamp
                ? homeTime(stamp, reading.state === 'stale')
                : t('Awaiting data')}
          </span>
        </>
      }
    >
      {output?.kind === 'chart' && output.data.length ? (
        <HomeChart
          label={panel.title}
          type={output.type}
          xKey={output.xKey}
          series={output.series}
          data={output.data}
          stacked={output.stacked}
          onActivate={onOpen}
        />
      ) : (
        <HomeEmpty action={onOpen} label={t('Open dashboard')}>
          {reading.state === 'failed'
            ? t('Could not refresh this source. Open its dashboard to check access.')
            : reading.state === 'running'
              ? t('This source is refreshing.')
              : t('No verified data for this period yet.')}
        </HomeEmpty>
      )}
    </HomeCard>
  )
}

const money = new Intl.NumberFormat(undefined, {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 1,
})
const count = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })

/** A single-value panel, kept small so charts carry Home. */
export function HomeValue({ item, onOpen }: { item: HomeBusinessPanel; onOpen: () => void }) {
  const { panel, reading } = item
  const output = reading.snapshot?.output
  const value =
    output?.kind === 'scalar'
      ? output.unit === 'usd'
        ? money.format(output.value)
        : output.unit === 'percent'
          ? `${count.format(output.value)}%`
          : count.format(output.value)
      : '—'
  const state =
    reading.state === 'failed'
      ? t('Refresh failed')
      : reading.state === 'running'
        ? t('This source is refreshing.')
        : reading.state === 'stale'
          ? t('Last checked over an hour ago')
          : output
            ? homeTime(panelStamp(item))
            : t('Awaiting data')

  return (
    <button
      type="button"
      className="business-home-value"
      data-state={reading.state}
      onClick={onOpen}
      aria-label={`${panel.title}: ${value} · ${state}. ${t('Open {name}', { name: item.dashboard.name })}`}
    >
      <span>{panel.title}</span>
      <strong>{value}</strong>
      <small>
        {output?.kind === 'scalar' && output.deltaPct !== undefined && reading.state !== 'failed'
          ? `${output.deltaPct >= 0 ? '↗' : '↘'} ${count.format(Math.abs(output.deltaPct))}% · `
          : ''}
        {state}
      </small>
    </button>
  )
}
