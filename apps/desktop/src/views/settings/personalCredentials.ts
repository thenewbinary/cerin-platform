import { useSyncExternalStore } from 'react'

import { parseAtlasError } from '../../api/errors.ts'
import { api } from '../../api.ts'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'
import { refreshPersonalAccess } from '../../lib/query/personalAccessRefresh.ts'
import { isNativePersonalProvider, isTeamScopedProvider } from '../../types/personal-credentials.ts'

import type {
  NativePersonalProvider,
  PersonalCredential,
  PersonalCredentialDeepLinkPayload,
  PersonalCredentialProvider,
} from '../../types.ts'

/** Fired after the main process claims an OAuth grant, so an open section refetches. */
export const PERSONAL_CREDENTIALS_CHANGED = 'personal-credentials:changed'

const NAMES: Record<NativePersonalProvider, string> = {
  github: 'GitHub',
  linear: 'Linear',
  gmail: 'Gmail',
  'google-drive': 'Google Drive',
  'google-calendar': 'Google Calendar',
}

/**
 * A provider's display name. Catalog providers are named by the server (the catalog, the
 * credential or the access options); the id itself is never shown.
 */
export function nameOf(provider: PersonalCredentialProvider, name?: string | null): string {
  if (isNativePersonalProvider(provider)) return NAMES[provider]

  return name?.trim() || t('Your personal account')
}

export const PERSONAL_CREDENTIALS_SECTION = 'account.personalCredentials'

const PERSONAL_CREDENTIAL_TIMEOUT_MS = 10 * 60_000

type PendingPersonalCredential = {
  provider: PersonalCredentialProvider
  teamId: string | undefined
  name: string
  /** The server's id for this attempt, once start answered; a return carrying it is ours. */
  state?: string
  wait: Promise<void>
  settle: () => void
  timeout?: ReturnType<typeof setTimeout>
}

// One attempt per provider and team: a second click waits on the first, and the same provider in
// another team is a separate attempt. GitHub and Linear follow the member, so they have no team.
const pendingPersonalCredentials = new Map<string, PendingPersonalCredential>()
const pendingListeners = new Set<() => void>()

function pendingKey(provider: PersonalCredentialProvider, teamId: string | undefined) {
  return `${isTeamScopedProvider(provider) ? (teamId ?? '') : ''}|${provider}`
}

function notifyPending() {
  for (const listener of pendingListeners) listener()
}

function settleAttempt(attempt: PendingPersonalCredential) {
  const key = pendingKey(attempt.provider, attempt.teamId)

  if (pendingPersonalCredentials.get(key) !== attempt) return
  pendingPersonalCredentials.delete(key)
  if (attempt.timeout) clearTimeout(attempt.timeout)
  attempt.settle()
  notifyPending()
}

/** Whether a connection of this provider is waiting on its browser return in this team. */
export function isConnecting(provider: PersonalCredentialProvider, teamId: string | undefined) {
  return pendingPersonalCredentials.has(pendingKey(provider, teamId))
}

function subscribePending(listener: () => void) {
  pendingListeners.add(listener)

  return () => {
    pendingListeners.delete(listener)
  }
}

/** The same, kept current: a row and its detail both show the attempt until it settles. */
export function useConnecting(provider: PersonalCredentialProvider, teamId: string | undefined) {
  return useSyncExternalStore(subscribePending, () => isConnecting(provider, teamId))
}

/** Gives up waiting on an attempt (the browser was closed), so Connect can start a fresh one. */
export function cancelPersonalCredential(
  provider: PersonalCredentialProvider,
  teamId: string | undefined,
) {
  const attempt = pendingPersonalCredentials.get(pendingKey(provider, teamId))

  if (attempt) settleAttempt(attempt)
}

/** Starts signing in to the member's own account and waits for its bounded browser return. */
export async function connectPersonalCredential(
  provider: PersonalCredentialProvider,
  teamId: string | undefined,
  options?: { name?: string },
): Promise<void> {
  const key = pendingKey(provider, teamId)
  const existing = pendingPersonalCredentials.get(key)

  if (existing) return existing.wait
  let settle!: () => void
  const wait = new Promise<void>((resolve) => {
    settle = resolve
  })
  const name = nameOf(provider, options?.name)
  const attempt: PendingPersonalCredential = { provider, teamId, name, wait, settle }

  pendingPersonalCredentials.set(key, attempt)
  notifyPending()
  attempt.timeout = setTimeout(() => {
    if (pendingPersonalCredentials.get(key) !== attempt) return
    settleAttempt(attempt)
    toast.error(
      t('Could not connect {name}', { name }),
      t('This connection attempt expired or was cancelled. Click Connect again.'),
    )
  }, PERSONAL_CREDENTIAL_TIMEOUT_MS)

  try {
    const { authorizeUrl, state } = await api.atlasStartPersonalCredential(
      provider,
      isTeamScopedProvider(provider) ? teamId : undefined,
    )

    if (pendingPersonalCredentials.get(key) !== attempt) return await wait
    attempt.state = state
    await api.appOpenExternal(authorizeUrl)

    return await wait
  } catch (err) {
    if (pendingPersonalCredentials.get(key) !== attempt) return wait
    settleAttempt(attempt)
    if (parseAtlasError(err).code === 'personal_credential_not_configured') {
      toast.error(t('Could not connect {name}', { name }), t('Not configured on this server yet'))
    } else {
      // Connect was a deliberate click: a failure the server did not describe still says so.
      toast.apiError(t('Could not connect {name}', { name }), err, {
        fallback: t('Please try again.'),
      })
    }
  }
}

/** The credential that applies in this team: Google grants are per team. */
export function credentialFor(
  credentials: PersonalCredential[] | null,
  provider: PersonalCredentialProvider,
  teamId: string | undefined,
): PersonalCredential | undefined {
  return credentials?.find(
    (c) => c.provider === provider && (!isTeamScopedProvider(provider) || c.teamId === teamId),
  )
}

/** The personal entries the Connectors page lists, with the words people search them by. */
export type PersonalConnector = {
  provider: NativePersonalProvider
  summary: string
  keywords: string
}

export const PERSONAL_CONNECTORS: PersonalConnector[] = [
  {
    provider: 'github',
    summary: t('Commits, PRs and comments authored by you.'),
    keywords: 'git',
  },
  { provider: 'linear', summary: t('Issues and comments authored by you.'), keywords: '' },
  {
    provider: 'gmail',
    summary: t('Read, draft and send your mail.'),
    keywords: 'google mail email inbox',
  },
  {
    provider: 'google-drive',
    summary: t('Find, read and save your own files.'),
    keywords: 'google docs sheets files',
  },
  {
    provider: 'google-calendar',
    summary: t('Check your schedule and set up events.'),
    keywords: 'google calendar events meetings schedule',
  },
]

/** The attempts a return answers: the one it names, else that provider's in its team, else all. */
function attemptsFor({ provider, state, teamId }: PersonalCredentialDeepLinkPayload) {
  const all = [...pendingPersonalCredentials.values()].filter((a) => a.provider === provider)
  const exact = state ? all.filter((a) => a.state === state) : []

  if (exact.length > 0) return exact
  if (teamId) {
    const inTeam = all.filter(
      (a) => pendingKey(provider, a.teamId) === pendingKey(provider, teamId),
    )

    if (inTeam.length > 0) return inTeam
  }

  // A return that names no attempt we know (an older build, or one started elsewhere).
  return state ? all.filter((a) => a.state === undefined) : all
}

/** Global handler for the claimed cerin://personal-credential deep link. */
export function announcePersonalCredential(payload: PersonalCredentialDeepLinkPayload) {
  const { provider, login, error } = payload
  const attempts = attemptsFor(payload)
  const name = attempts[0]?.name ?? nameOf(provider)

  for (const attempt of attempts) settleAttempt(attempt)
  // Success is the claim having completed; the account label is optional.
  if (payload.completed || login) {
    toast.success(
      login ? t('Connected {name} as {login}', { name, login }) : t('Connected {name}', { name }),
    )
    refreshPersonalAccess(payload.teamId ?? attempts[0]?.teamId)
  } else if (error === 'oauth_not_ready') {
    toast.error(
      t('Couldn’t connect {name}', { name }),
      t('This link expired or was started from another account.'),
    )
  } else {
    toast.error(t('Couldn’t connect {name}', { name }), t('Please try again.'))
  }
}

/** The personal entries a search keeps; every term has to match, as in the team catalog. */
export function matchingPersonalConnectors(terms: string[]) {
  return PERSONAL_CONNECTORS.filter(({ provider, summary, keywords }) => {
    const haystack = `${nameOf(provider)} ${summary} ${provider} personal ${keywords}`.toLowerCase()

    return terms.every((term) => haystack.includes(term))
  })
}
