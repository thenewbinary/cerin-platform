import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { INLINE_LINK } from '../../components/ui/inline-link'
import { toast } from '../../components/ui/toast'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { refreshPersonalAccess } from '../../lib/query/personalAccessRefresh'
import { isGoogle, isNativePersonalProvider, isTeamScopedProvider } from '../../types'
import { needsTeamGoogleClient } from '../settings/googleClient'
import { GOOGLE_CLIENT_GUIDE_URL } from '../settings/GoogleOAuthClientCard'
import { PersonalAccountLines } from '../settings/PersonalAccountLines'
import { MULTI_ACCOUNT_PROVIDERS, credentialsFor } from '../settings/personalAccounts'
import {
  cancelPersonalCredential,
  connectPersonalCredential,
  nameOf,
  useConnecting,
} from '../settings/personalCredentials'
import { useAdminName } from '../settings/useAdminName'

import { canStart, entryState, reasonIsTransient, reasonText } from './business-catalog-model'
import { usePersonalCredentials } from './use-personal-credentials'

import type { PersonalCredential, PersonalCredentialProvider } from '../../types'
import type { ConnectorCatalogItem } from '../../types/business-connectors'

/** A Google account waits for the team's OAuth client: admins can add it, everyone else asks one. */
function GoogleClientHint({
  teamId,
  onOpenTeamSettings,
}: {
  teamId: string
  onOpenTeamSettings: () => void
}) {
  const role = useTeamRole(teamId)
  const isAdmin = role === 'ADMINISTRATOR'
  const admin = useAdminName(teamId, role !== undefined && !isAdmin)

  return (
    <p className="mt-1 text-[12px] text-secondary">
      {admin
        ? t('Needs a Google OAuth client. Ask {name} to add one in Team settings.', { name: admin })
        : t('Needs a Google OAuth client in Team settings.')}{' '}
      <button
        type="button"
        className={INLINE_LINK}
        onClick={() => void api.appOpenExternal(GOOGLE_CLIENT_GUIDE_URL)}
      >
        {t('Setup guide')}
      </button>
      {isAdmin && (
        <>
          {' · '}
          <button type="button" className={INLINE_LINK} onClick={onOpenTeamSettings}>
            {t('Open Team settings')}
          </button>
        </>
      )}
    </p>
  )
}

/**
 * Whether a new connection may start. Native providers keep their rules. A catalog provider starts
 * only on the server's say-so; without its catalog entry (not loaded, or the catalog is off) its
 * accounts stay manageable but no new one starts.
 */
function startRule(
  provider: PersonalCredentialProvider,
  entry: ConnectorCatalogItem | undefined,
  accounts: PersonalCredential[],
): { first: boolean; another: boolean } {
  if (isNativePersonalProvider(provider)) {
    return { first: true, another: MULTI_ACCOUNT_PROVIDERS.includes(provider) }
  }
  if (!entry || !canStart(entry)) return { first: false, another: false }
  // Each verdict must match what the member has: an entry read before their first account
  // arrived says "connect", which never means "add another".
  const state = entryState(entry)

  return {
    first: accounts.length === 0 && state === 'available',
    another: accounts.length > 0 && state === 'connected',
  }
}

/**
 * The member's own accounts for one service, shown in its detail: each account has its own
 * Disconnect, and a provider that allows it can connect another account beside the first. Catalog
 * services follow the server's verdict; their accounts come from the member's own list, so they
 * stay manageable whatever the catalog shows.
 */
export function PersonalAccountManager({
  teamId,
  provider,
  entry,
  name: givenName,
  onOpenTeamSettings,
}: {
  teamId: string
  provider: PersonalCredentialProvider
  /** Catalog providers: the freshest catalog entry known for it, if any. */
  entry?: ConnectorCatalogItem
  name?: string
  onOpenTeamSettings: () => void
}) {
  const queryClient = useQueryClient()
  const { credentials, failed, googleClient, refresh } = usePersonalCredentials(teamId)
  const connecting = useConnecting(provider, teamId)
  const [busy, setBusy] = useState(false)
  const [disconnecting, setDisconnecting] = useState<PersonalCredential | null>(null)
  const accounts = credentialsFor(credentials, provider, teamId)
  const name = nameOf(provider, givenName ?? entry?.displayName ?? accounts[0]?.name)
  const needsTeamClient = accounts.length === 0 && needsTeamGoogleClient(provider, googleClient)
  const rule = startRule(provider, entry, accounts)
  const reason = entry && entryState(entry) !== 'connected' ? reasonText(entry) : null

  async function connect() {
    setBusy(true)
    try {
      await connectPersonalCredential(provider, teamId, { name })
    } finally {
      setBusy(false)
    }
  }

  async function disconnect({ id }: PersonalCredential) {
    setBusy(true)
    try {
      // This Cerin connection only; the member's other accounts stay.
      await api.atlasDeletePersonalCredential(
        provider,
        isTeamScopedProvider(provider) ? teamId : undefined,
        id,
      )
      toast.success(t('{name} disconnected', { name }))
      refreshPersonalAccess(isTeamScopedProvider(provider) ? teamId : undefined)
    } catch (err) {
      toast.apiError(t('Could not disconnect {name}', { name }), err, {
        fallback: t('Please try again.'),
      })
      refresh()
    } finally {
      setBusy(false)
    }
  }

  // The list could not be read: say nothing about what is connected, and offer to read it again.
  if (failed) {
    return (
      <Button type="button" size="sm" variant="secondary" onClick={refresh}>
        {t('Retry')}
      </Button>
    )
  }
  if (credentials === null) return <p role="status">{t('Loading…')}</p>

  return (
    <div>
      {reason && (
        <p className="mb-2 flex flex-wrap items-center gap-2 text-[12.5px] text-secondary">
          <span>{reason}</span>
          {entry && reasonIsTransient(entry) && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() =>
                void queryClient.invalidateQueries({ queryKey: queryKeys.connectorCatalog(teamId) })
              }
            >
              {t('Retry')}
            </Button>
          )}
        </p>
      )}
      {accounts.length === 0 ? (
        rule.first && (
          <span className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={busy || connecting || needsTeamClient}
              onClick={() => void connect()}
            >
              {connecting ? t('Connecting…') : t('Connect')}
            </Button>
            {connecting && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => cancelPersonalCredential(provider, teamId)}
              >
                {t('Cancel')}
              </Button>
            )}
          </span>
        )
      ) : (
        <PersonalAccountLines
          accounts={accounts}
          busy={busy || connecting}
          canAddMore={rule.another}
          onDisconnect={setDisconnecting}
          onConnectAnother={() => void connect()}
        />
      )}
      {entry?.connect.setupUrl && entryState(entry) === 'setup_required' && (
        <button
          type="button"
          className={`${INLINE_LINK} mt-1 text-[12px]`}
          onClick={() => void api.appOpenExternal(entry.connect.setupUrl ?? '')}
        >
          {t('Setup guide')}
        </button>
      )}
      {needsTeamClient && (
        <GoogleClientHint teamId={teamId} onOpenTeamSettings={onOpenTeamSettings} />
      )}
      <ConfirmDialog
        open={disconnecting !== null}
        title={t('Disconnect {name}', { name })}
        description={
          disconnecting?.provider === 'github' || disconnecting?.provider === 'linear'
            ? t(
                '{login} is disconnected and its grant is revoked at the provider. Your other accounts stay connected. Bots and tasks that used {login} may need to pick another account.',
                { login: disconnecting.login ?? name },
              )
            : disconnecting && isGoogle(disconnecting.provider)
              ? t(
                  'Your Bots and tasks will no longer have access. Google revokes the grant once neither Gmail nor Google Drive is connected.',
                )
              : t('Your Bots and tasks will no longer have access.')
        }
        confirmLabel={t('Disconnect')}
        destructive
        onConfirm={() => (disconnecting ? disconnect(disconnecting) : undefined)}
        onClose={() => setDisconnecting(null)}
      />
    </div>
  )
}
