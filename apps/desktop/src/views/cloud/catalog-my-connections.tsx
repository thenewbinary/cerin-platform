import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { isComposioProvider } from '../../types/personal-credentials'
import { credentialsFor } from '../settings/personalAccounts'
import { nameOf } from '../settings/personalCredentials'

import { CatalogConnectionRow } from './business-catalog-rows'

import type { PersonalCredential, PersonalCredentialProvider } from '../../types'

/**
 * The member's catalog accounts in this team, once per provider, from their own account list:
 * a connection stays manageable whether or not any catalog page carries it.
 */
export function CatalogMyConnections({
  teamId,
  credentials,
  failed,
  onRetry,
  names,
  onOpen,
}: {
  teamId: string
  /** Names from loaded catalog pages, for accounts the list returns without one. */
  names: ReadonlyMap<string, string>
  credentials: PersonalCredential[] | null
  /** The list could not be read: offer to read it again rather than show nothing connected. */
  failed: boolean
  onRetry: () => void
  onOpen: (provider: PersonalCredentialProvider, name: string, toolkit?: string | null) => void
}) {
  if (failed) {
    return (
      <Button variant="secondary" size="sm" onClick={onRetry}>
        {t('Retry')}
      </Button>
    )
  }
  const providers = [
    ...new Set(
      (credentials ?? [])
        .filter((credential) => isComposioProvider(credential.provider))
        .map((credential) => credential.provider),
    ),
  ]
    .map((provider) => ({ provider, accounts: credentialsFor(credentials, provider, teamId) }))
    .filter(({ accounts }) => accounts.length > 0)

  if (providers.length === 0) return null

  return (
    <div className="-mx-2 grid grid-cols-1 gap-x-5 gap-y-0.5 sm:grid-cols-2">
      {providers.map(({ provider, accounts }) => {
        const name = nameOf(provider, accounts[0]?.name ?? names.get(provider))

        return (
          <CatalogConnectionRow
            key={provider}
            provider={provider}
            toolkit={accounts[0]?.toolkit}
            name={name}
            accounts={accounts}
            onOpen={() => onOpen(provider, name, accounts[0]?.toolkit)}
          />
        )
      })}
    </div>
  )
}
