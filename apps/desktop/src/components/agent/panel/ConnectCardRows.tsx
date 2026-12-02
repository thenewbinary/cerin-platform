import { Check, Loader2 } from 'lucide-react'

import { t } from '../../../i18n'
import { CloudLogo } from '../../CloudLogo'
import { LinearMark } from '../../LinearMark'
import { Button } from '../../ui/button'

import { isComposioProvider } from '../../../types/personal-credentials'
import { ServiceMark } from '../../../views/cloud/catalog-logo'

import { connectItem } from './connectCardItems'

import type { ConnectProvider, ConnectRowStatus } from './connectCardModel'
import type { PersonalCredentialProvider } from '../../../types'

// A team connector, or the member's own credential on a personal card.
type RowProvider = ConnectProvider | PersonalCredentialProvider

const ACTION_LABEL: Partial<Record<ConnectRowStatus, string>> = {
  error: t('Try again'),
  available: t('Use in task'),
}

function ProviderLogo({ provider, name }: { provider: RowProvider; name: string }) {
  return (
    <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-surface-sheet">
      {isComposioProvider(provider) ? (
        <ServiceMark provider={provider} name={name} size={18} />
      ) : provider === 'linear' ? (
        <LinearMark size={18} />
      ) : (
        <CloudLogo provider={provider} size={18} />
      )}
    </div>
  )
}

function RowAction({
  status,
  interactive,
  blocked,
  onConnect,
  onUse,
}: {
  status: ConnectRowStatus
  interactive: boolean
  /** Why this viewer cannot bind it: shown instead of Connect, which could only fail. */
  blocked?: { label: string }
  onConnect?: () => void
  onUse: () => void
}) {
  if (status === 'connected') {
    return (
      <span className="t-share-in inline-flex items-center gap-1 text-[12.5px] font-medium text-success">
        <Check className="t-share-pop h-3.5 w-3.5" strokeWidth={2.4} aria-hidden="true" />
        {t('Connected')}
      </span>
    )
  }
  if (!interactive) return <span className="text-[12px] text-tertiary">{t('Not connected')}</span>
  if (status === 'choose') {
    return (
      <span className="text-[12px] text-tertiary">{t('Pick one in the credential picker')}</span>
    )
  }
  // Only Connect is blocked: selecting what the team already bound is not a bind,
  // so an `available` row keeps its "Use in task" for every member.
  const use = status === 'available'

  if (blocked && !use) return <span className="text-[12px] text-tertiary">{blocked.label}</span>

  const busy = status === 'connecting'
  const label = ACTION_LABEL[status] ?? t('Connect')

  return (
    <div className="flex items-center gap-2">
      {status === 'cancelled' && (
        <span className="t-share-in text-[12px] text-tertiary">{t('Cancelled')}</span>
      )}
      <Button
        variant="secondary"
        size="sm"
        className="h-7 min-w-[84px] px-2.5 text-[12.5px]"
        disabled={busy}
        onClick={use ? onUse : onConnect}
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-label={t('Connecting')} />
        ) : (
          label
        )}
      </Button>
    </div>
  )
}

export function ConnectRow({
  provider,
  status,
  interactive,
  blocked,
  onConnect,
  onUse,
  name,
}: {
  provider: RowProvider
  status: ConnectRowStatus
  interactive: boolean
  blocked?: { label: string }
  /** Absent on a personal row, which is connected in Settings and only ever selected here. */
  onConnect?: () => void
  onUse: () => void
  /** A catalog provider's display name, from the access options or the catalog. */
  name?: string
}) {
  const item = connectItem(provider, name)
  const shown = item?.name ?? provider

  return (
    <li className="flex items-center gap-3 border-t border-line-control/60 px-4 py-2.5">
      <ProviderLogo provider={provider} name={shown} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-main">{shown}</div>
        {item?.description && (
          <div className="truncate text-[12px] text-tertiary">{item.description}</div>
        )}
      </div>
      <RowAction
        key={status}
        status={status}
        interactive={interactive}
        blocked={blocked}
        onConnect={onConnect}
        onUse={onUse}
      />
    </li>
  )
}

export function ConnectHeader({
  providers,
  reason,
  names,
}: {
  providers: RowProvider[]
  reason: string
  /** Catalog providers' display names; one without a known name gets the generic heading. */
  names?: ReadonlyMap<string, string>
}) {
  const only = providers.length === 1 ? providers[0] : undefined
  const single =
    only && (!isComposioProvider(only) || names?.has(only))
      ? connectItem(only, names?.get(only))?.name
      : undefined

  return (
    <div className="px-4 pb-2.5 pt-3.5">
      <div className="text-[13.5px] font-medium text-main">
        {single ? t('Connect {name}', { name: single }) : t('Connect apps to continue')}
      </div>
      {reason && <AgentQuote text={reason} />}
    </div>
  )
}

// The agent wrote this; quote it so it can't pass for an app message.
export function AgentQuote({ text }: { text: string }) {
  return (
    <blockquote className="mt-1.5 whitespace-pre-wrap border-l-2 border-line-control pl-2 text-[12.5px] leading-snug text-secondary">
      <span className="text-tertiary">{t('Reason given:')} </span>
      {text}
    </blockquote>
  )
}
