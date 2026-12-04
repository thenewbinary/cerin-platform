import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ChevronDown, Loader2 } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { growthOverviewQuery } from '../../lib/query/growth'

import { BILLING_UNREACHABLE } from './billing'
import { LoadFailed } from './shared'

import type { CloudComputerProvider, GrowthOverview, GrowthRails } from '../../types/growth'

const usd = (value: number) =>
  value.toLocaleString(undefined, { style: 'currency', currency: 'USD' })

const PROVIDERS: Record<CloudComputerProvider, () => string> = {
  fly: () => t('Cerin Boxes'),
  instabox: () => t('Cloud Box'),
  none: () => t('Local only'),
}

const RAILS: { key: keyof GrowthRails; label: () => string }[] = [
  { key: 'socialIntel', label: () => t('Social Intel') },
  { key: 'treg', label: () => t('Social Publishing') },
  { key: 'phonicVoice', label: () => t('Voice Outreach') },
  { key: 'openCommerce', label: () => t('Commerce') },
]

type CreditPack = Parameters<typeof api.boxBillingCreditsPage>[1]

const PACKS: { pack: CreditPack; label: () => string }[] = [
  { pack: 'cerin_credits_25', label: () => t('{amount} credits', { amount: usd(25) }) },
  { pack: 'cerin_credits_100', label: () => t('{amount} credits', { amount: usd(100) }) },
  { pack: 'cerin_credits_500', label: () => t('{amount} credits', { amount: usd(500) }) },
]

/** Opens Stripe Checkout for a credit pack in the browser. */
function BuyCredits({ teamId }: { teamId: string }) {
  const [opening, setOpening] = useState(false)

  const buy = async (pack: CreditPack) => {
    if (opening) return
    setOpening(true)
    try {
      await api.appOpenExternal((await api.boxBillingCreditsPage(teamId, pack)).url)
    } catch (error) {
      toast.apiError(t('Could not open billing'), error, { fallback: BILLING_UNREACHABLE })
    } finally {
      setOpening(false)
    }
  }

  return (
    <Menu>
      <MenuTrigger
        disabled={opening}
        render={<Button type="button" size="sm" variant="secondary" className="shrink-0 gap-1" />}
      >
        {opening ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" /> : null}
        {t('Buy credits')}
        <ChevronDown className="size-3.5 text-tertiary" />
      </MenuTrigger>
      <MenuContent side="bottom" align="end">
        {PACKS.map(({ pack, label }) => (
          <MenuItem key={pack} onClick={() => void buy(pack)}>
            {label()}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}

function Credits({
  credits,
  teamId,
  canBuy,
}: {
  credits: GrowthOverview['modelRouter']
  teamId: string
  canBuy: boolean
}) {
  const metered = credits.enabled && credits.grantedUsd > 0
  const empty = credits.enabled && credits.grantedUsd === 0
  const share = metered
    ? Math.min(100, Math.max(0, (credits.remainingUsd / credits.grantedUsd) * 100))
    : 0

  return (
    <div className="px-5 py-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] font-medium text-main">{t('Cerin AI Credits')}</span>
        <div className="flex min-w-0 items-center gap-3">
          {metered && (
            <span className="text-[13px] tabular-nums text-secondary">
              {t('{remaining} remaining of {granted}', {
                remaining: usd(credits.remainingUsd),
                granted: usd(credits.grantedUsd),
              })}
            </span>
          )}
          {empty && (
            <span className="text-[12.5px] tabular-nums text-tertiary">
              {t('{amount} balance', { amount: usd(0) })}
            </span>
          )}
          {!credits.enabled && (
            <span className="text-[12.5px] text-tertiary">{t('Not configured')}</span>
          )}
          {credits.enabled && canBuy && <BuyCredits teamId={teamId} />}
        </div>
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

/** The team's AI credits and growth stack, at a glance, for every team whatever its plan.
 *  Only an admin (`canBuy`) sees Buy credits, as only an admin can pay. */
export function GrowthOverviewCard({
  teamId,
  canBuy = false,
}: {
  teamId: string
  canBuy?: boolean
}) {
  const { data, isError, refetch } = useQuery(growthOverviewQuery(teamId))
  const retry = () => void refetch()

  return (
    <section
      aria-label={t('Growth Control Center')}
      aria-busy={!data && !isError}
      className="divide-y divide-line-control rounded-[10px] border border-line-control bg-surface-sheet"
    >
      {data && <Overview data={data} teamId={teamId} canBuy={canBuy} />}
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
          <span className="text-[11.5px] text-tertiary">{t('Capabilities')}</span>
          <span className="text-[13px] text-main">—</span>
        </div>
      </div>
    </>
  )
}

function Overview({
  data,
  teamId,
  canBuy,
}: {
  data: GrowthOverview
  teamId: string
  canBuy: boolean
}) {
  const brand = data.businessContext

  return (
    <>
      <Credits credits={data.modelRouter} teamId={teamId} canBuy={canBuy} />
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
          <span className="text-[11.5px] text-tertiary">{t('Capabilities')}</span>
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
