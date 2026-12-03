import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { growthOverviewQuery } from '../../lib/query/growth'

import { LoadFailed } from './shared'

import type { CloudComputerProvider, GrowthOverview, GrowthRails } from '../../types/growth'

const usd = (value: number) =>
  value.toLocaleString(undefined, { style: 'currency', currency: 'USD' })

const PROVIDERS: Record<CloudComputerProvider, () => string> = {
  fly: () => t('Fly Machines'),
  instabox: () => t('Cloud Box'),
  none: () => t('Local only'),
}

const RAILS: { key: keyof GrowthRails; label: () => string }[] = [
  { key: 'socialIntel', label: () => t('Social Intel') },
  { key: 'treg', label: () => t('Treg') },
  { key: 'phonicVoice', label: () => t('Voice') },
  { key: 'openCommerce', label: () => t('Commerce') },
]

function Credits({ credits }: { credits: GrowthOverview['modelRouter'] }) {
  const metered = credits.enabled && credits.grantedUsd > 0
  const share = metered
    ? Math.min(100, Math.max(0, (credits.remainingUsd / credits.grantedUsd) * 100))
    : 0

  return (
    <div className="px-5 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-medium text-main">{t('Cerin AI Credits')}</span>
        {metered ? (
          <span className="text-[13px] tabular-nums text-secondary">
            {t('{remaining} remaining of {granted}', {
              remaining: usd(credits.remainingUsd),
              granted: usd(credits.grantedUsd),
            })}
          </span>
        ) : (
          <span className="text-[12.5px] text-tertiary">
            {credits.enabled ? t('Included with workspace') : t('Not configured')}
          </span>
        )}
      </div>
      {metered && (
        <div className="mt-3 h-[3px] overflow-hidden rounded-full bg-line-control">
          <div
            role="progressbar"
            aria-label={t('Cerin AI Credits')}
            aria-valuenow={Math.round(share)}
            aria-valuemin={0}
            aria-valuemax={100}
            className={clsx(
              'h-full rounded-full',
              share > 15 ? 'bg-status-success' : 'bg-status-warning',
            )}
            style={{ width: `${String(share)}%` }}
          />
        </div>
      )}
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[11.5px] text-tertiary">{label}</span>
      <span className="text-[13px] text-main">{value}</span>
    </div>
  )
}

function RailPill({ label, on }: { label: string; on: boolean }) {
  return (
    <span
      className={clsx(
        'inline-flex h-6 items-center gap-1.5 rounded-full border border-line-control bg-surface-raised px-2 text-[12px]',
        on ? 'text-main' : 'text-tertiary',
      )}
      title={on ? t('Connected') : t('Not connected')}
    >
      <span
        aria-hidden
        className={clsx('size-1.5 rounded-full', on ? 'bg-status-success' : 'bg-line-control')}
      />
      {label}
    </span>
  )
}

/** The team's AI credits and growth stack, at a glance, for every team whatever its plan. */
export function GrowthOverviewCard({ teamId }: { teamId: string }) {
  const { data, isError, refetch } = useQuery(growthOverviewQuery(teamId))
  const retry = () => void refetch()

  return (
    <section
      aria-label={t('Growth Control Center')}
      aria-busy={!data && !isError}
      className="divide-y divide-line-control rounded-[10px] border border-line-control bg-surface-sheet"
    >
      {data && <Overview data={data} />}
      {!data && isError && (
        <div className="px-5 py-4">
          <LoadFailed message={t('Couldn’t load growth overview.')} onRetry={retry} />
        </div>
      )}
      {!data && !isError && <Loading />}
      {data && isError && (
        <p className="flex items-center gap-2 px-5 py-2 text-[12px] text-tertiary">
          {t('Couldn’t refresh')}
          <Button type="button" size="sm" variant="ghost" onClick={retry}>
            {t('Retry')}
          </Button>
        </p>
      )}
    </section>
  )
}

function Loading() {
  return (
    <>
      <div className="flex items-baseline justify-between gap-3 px-5 py-4">
        <span className="text-[13px] font-medium text-main">{t('Cerin AI Credits')}</span>
        <span className="text-[12.5px] text-tertiary">{t('Loading…')}</span>
      </div>
      <div className="grid grid-cols-2 divide-x divide-line-control">
        <div className="flex flex-col gap-3 px-5 py-4">
          <Fact label={t('Computers')} value="—" />
          <Fact label={t('Shared Brand Kit')} value="—" />
        </div>
        <div className="flex flex-col gap-2 px-5 py-4">
          <span className="text-[11.5px] text-tertiary">{t('Growth Rails')}</span>
          <span className="text-[13px] text-main">—</span>
        </div>
      </div>
    </>
  )
}

function Overview({ data }: { data: GrowthOverview }) {
  const brand = data.businessContext

  return (
    <>
      <Credits credits={data.modelRouter} />
      <div className="grid grid-cols-2 divide-x divide-line-control">
        <div className="flex flex-col gap-3 px-5 py-4">
          <Fact label={t('Computers')} value={PROVIDERS[data.cloudComputerProvider]()} />
          <Fact
            label={t('Shared Brand Kit')}
            value={
              brand.configured
                ? [t('Configured'), brand.companyName].filter(Boolean).join(' · ')
                : t('Not set up yet')
            }
          />
        </div>
        <div className="flex flex-col gap-2 px-5 py-4">
          <span className="text-[11.5px] text-tertiary">{t('Growth Rails')}</span>
          <div className="flex flex-wrap gap-1.5">
            {RAILS.map((rail) => (
              <RailPill key={rail.key} label={rail.label()} on={data.rails[rail.key]} />
            ))}
          </div>
        </div>
      </div>
    </>
  )
}
