import { t } from '../../../i18n/index.ts'
import { isNativePersonalProvider, isTeamScopedProvider } from '../../../types'
import { nameOf } from '../../../views/settings/personalCredentials'

import { ownAccountRow } from './ownAccountRow'

import type { PersonalCredentialProvider } from '../../../types'

/**
 * A member's own accounts of one provider, as one selector row. Ticking the provider covers every
 * account, so the row names the first and counts the rest; the count never truncates away, and the
 * tooltip lists every login. An account the service named no label for reads as just "You".
 */
export function OwnAccountLabel({
  provider,
  accounts,
  name,
  accountCount,
}: {
  provider: PersonalCredentialProvider
  accounts: { login: string | null }[]
  /** Catalog providers: the server's display name. */
  name?: string
  /** Accounts behind the row when the options carry a count rather than one entry each. */
  accountCount?: number
}) {
  // Google and catalog rows name their service; GitHub and Linear rows always did without it.
  const prefix =
    isTeamScopedProvider(provider) || !isNativePersonalProvider(provider)
      ? `${nameOf(provider, name)} · `
      : ''
  const you = (login: string) =>
    `${prefix}${login ? t('You ({login}) · Personal', { login }) : t('Your personal account')}`
  const logins = accounts.flatMap((account) => (account.login ? [account.login] : []))
  const count = Math.max(accountCount ?? 0, accounts.length, logins.length)
  const row = ownAccountRow(logins.length > 0 ? logins : [''], you, (more) =>
    t('+{count} more', { count: more }),
  )
  const more = count > 1 ? t('+{count} more', { count: count - 1 }) : row.more

  return (
    <>
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-main" title={row.title}>
        {row.text}
      </span>
      {more && <span className="flex-none text-[12px] text-tertiary">{more}</span>}
    </>
  )
}
