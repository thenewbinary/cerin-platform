/* eslint-disable max-lines -- existing Google flow and exact generic account binding share one provider protocol */
// Gmail, Google Drive and Google Calendar through Composio-managed auth, for
// teams that have not added their own Google OAuth client. Composio holds the Google grant;
// Cerin keeps only the connected account id and runs tools through it with
// its own server-side API key. https://docs.composio.dev/docs/authenticating-users
import { randomBytes } from 'node:crypto'

import { notConfigured } from './exchange'
import { googleComposioEnabled } from './google'

import type { GoogleProvider } from './google'
import type { ComposioGenericAuthMode } from '@/lib/composio'
import type { PersonalCredentialPendingOAuth, PersonalCredentialProvider } from '@/models'

import {
  composioRequest as call,
  listComposioAuthConfigs,
  resolveExactComposioAuthConfig,
} from '@/lib/composio'
import { AppError } from '@/lib/errors'
import { personalCredentialPendingOAuth } from '@/models'

const PROFILE: Record<
  GoogleProvider,
  { toolkit: string; tool: string; email: (data: unknown) => unknown }
> = {
  gmail: {
    toolkit: 'gmail',
    tool: 'GMAIL_GET_PROFILE',
    email: (d) => (d as { emailAddress?: unknown }).emailAddress,
  },
  'google-drive': {
    toolkit: 'googledrive',
    tool: 'GOOGLEDRIVE_GET_ABOUT',
    email: (d) => (d as { user?: { emailAddress?: unknown } }).user?.emailAddress,
  },
  'google-calendar': {
    toolkit: 'googlecalendar',
    tool: 'GOOGLECALENDAR_GET_CURRENT_USER',
    email: (d) => (d as { email?: unknown }).email,
  },
}

// The managed Gmail config uses Composio's default scopes, which include full
// https://mail.google.com/ and so could permanently delete mail. A team-client
// grant (gmail.modify) cannot, so these tools are refused here to keep the same
// reach: trash instead. Drive is full `drive` on both paths, which can delete
// files and empty the trash, so Drive keeps those tools.
const BLOCKED = new Set([
  'GMAIL_DELETE_MESSAGE',
  'GMAIL_DELETE_THREAD',
  'GMAIL_BATCH_DELETE_MESSAGES',
])

// The managed Calendar config uses Composio's default scopes, which can also share,
// create and delete whole calendars. A team-client grant is calendar.events only,
// so here only event tools run, plus the profile and clock tools.
const CALENDAR_TOOLS = new Set([
  'GOOGLECALENDAR_BATCH_EVENTS',
  'GOOGLECALENDAR_CREATE_EVENT',
  'GOOGLECALENDAR_DELETE_EVENT',
  'GOOGLECALENDAR_EVENTS_GET',
  'GOOGLECALENDAR_EVENTS_IMPORT',
  'GOOGLECALENDAR_EVENTS_INSTANCES',
  'GOOGLECALENDAR_EVENTS_LIST',
  'GOOGLECALENDAR_EVENTS_MOVE',
  'GOOGLECALENDAR_FIND_EVENT',
  'GOOGLECALENDAR_GET_CURRENT_DATE_TIME',
  'GOOGLECALENDAR_GET_CURRENT_USER',
  'GOOGLECALENDAR_PATCH_EVENT',
  'GOOGLECALENDAR_QUICK_ADD',
  'GOOGLECALENDAR_REMOVE_ATTENDEE',
  'GOOGLECALENDAR_SYNC_EVENTS',
  'GOOGLECALENDAR_UPDATE_EVENT',
])

/** The toolkit an agent's tool belongs to, so it can only use the member's own connection for it. */
export function composioToolProvider(tool: string): GoogleProvider | null {
  if (BLOCKED.has(tool)) return null
  if (/^GMAIL_[A-Z0-9_]+$/u.test(tool)) return 'gmail'
  if (/^GOOGLEDRIVE_[A-Z0-9_]+$/u.test(tool)) return 'google-drive'
  if (CALENDAR_TOOLS.has(tool)) return 'google-calendar'

  return null
}

/** Connected accounts are per Cerin team and member, like the team-client grants. */
export const composioUserId = (teamId: string, userId: string) => `${teamId}:${userId}`

export type GenericComposioAccount = {
  id: string
  status?: string
  user_id?: string
  toolkit?: { slug?: string }
  auth_config?: { id?: string; auth_scheme?: string }
}

async function genericAccount(accountId: string): Promise<GenericComposioAccount> {
  return call<GenericComposioAccount>('GET', `/connected_accounts/${encodeURIComponent(accountId)}`)
}

export async function verifyGenericComposioAccount(args: {
  accountId: string
  userId: string
  teamId: string
  toolkit: string
  authConfigId: string
  authScheme: string
}): Promise<GenericComposioAccount> {
  const account = await genericAccount(args.accountId)

  if (
    account.id !== args.accountId ||
    account.status !== 'ACTIVE' ||
    account.user_id !== composioUserId(args.teamId, args.userId) ||
    account.toolkit?.slug !== args.toolkit ||
    account.auth_config?.id !== args.authConfigId ||
    account.auth_config?.auth_scheme?.toUpperCase() !== args.authScheme.toUpperCase()
  ) {
    throw new AppError(
      409,
      'composio_connection_binding_mismatch',
      "This connection couldn't be confirmed. Try connecting again.",
    )
  }

  return account
}

/**
 * Legacy Google executions follow the account's actual config. A stored pin
 * must match it; an older record without a pin gets one from the account. The
 * lookup is by that exact config id, never the newest or only managed config.
 */
export async function verifyCompatibleGoogleComposioAccount(args: {
  accountId: string
  userId: string
  teamId: string
  toolkit: string
  pinnedAuthConfigId: string | null
  pinnedAuthScheme: string | null
}): Promise<GenericComposioAccount> {
  const account = await genericAccount(args.accountId)
  const authConfigId = account.auth_config?.id
  const authScheme = account.auth_config?.auth_scheme?.toUpperCase()

  if (
    account.id !== args.accountId ||
    account.status !== 'ACTIVE' ||
    account.user_id !== composioUserId(args.teamId, args.userId) ||
    account.toolkit?.slug !== args.toolkit ||
    !authConfigId ||
    !authScheme ||
    (args.pinnedAuthConfigId !== null && args.pinnedAuthConfigId !== authConfigId) ||
    (args.pinnedAuthScheme !== null && args.pinnedAuthScheme.toUpperCase() !== authScheme)
  )
    throw new AppError(
      409,
      'composio_connection_binding_mismatch',
      "This connection couldn't be confirmed. Try connecting again.",
    )

  const authConfig = (await listComposioAuthConfigs(args.toolkit)).find(
    (config) =>
      config.id === authConfigId &&
      config.status === 'ENABLED' &&
      config.toolkit?.slug === args.toolkit &&
      config.auth_scheme?.toUpperCase() === authScheme,
  )

  if (!authConfig)
    throw new AppError(
      409,
      'composio_connection_binding_mismatch',
      "This connection couldn't be confirmed. Try connecting again.",
    )

  return account
}

export async function startGenericComposioConnection(args: {
  provider: PersonalCredentialProvider
  toolkit: string
  mode: ComposioGenericAuthMode
  userId: string
  teamId: string
  displayName?: string
  redirectUri: string
  expiresAt: Date
}): Promise<{ state: string; authorizeUrl: string }> {
  const config = await resolveExactComposioAuthConfig({
    toolkitSlug: args.toolkit,
    mode: args.mode,
    createIfMissing: true,
  })

  if (config.status !== 'ready') {
    throw new AppError(
      409,
      'composio_auth_config_not_ready',
      config.reason === 'auth_config_ambiguous'
        ? "This app has more than one connection setup, so it can't be connected yet"
        : 'This app needs setup before you can connect it',
    )
  }

  const state = randomBytes(24).toString('base64url')
  const link = await call<{
    redirect_url?: string
    connected_account_id?: string
  }>('POST', '/connected_accounts/link', {
    auth_config_id: config.id,
    user_id: composioUserId(args.teamId, args.userId),
    callback_url: `${args.redirectUri}?state=${encodeURIComponent(state)}`,
    allow_multiple: true,
  })

  if (
    typeof link.connected_account_id !== 'string' ||
    !/^ca_[A-Za-z0-9_-]+$/u.test(link.connected_account_id)
  )
    throw new AppError(
      502,
      'composio_invalid_account',
      "The connection didn't finish. Try connecting again.",
    )
  let redirect: URL

  try {
    redirect = new URL(link.redirect_url ?? '')
  } catch {
    throw new AppError(
      502,
      'composio_invalid_link',
      "The connection didn't finish. Try connecting again.",
    )
  }
  if (
    redirect.protocol !== 'https:' ||
    redirect.hostname !== 'connect.composio.dev' ||
    redirect.port ||
    redirect.username ||
    redirect.password
  )
    throw new AppError(
      502,
      'composio_invalid_link',
      "The connection didn't finish. Try connecting again.",
    )

  try {
    await personalCredentialPendingOAuth().insertOne({
      _id: state,
      userId: args.userId,
      provider: args.provider,
      teamId: args.teamId,
      toolkit: args.toolkit,
      ...(args.displayName ? { name: args.displayName } : {}),
      composioAccountId: link.connected_account_id,
      composioAuthConfigId: config.id,
      composioAuthScheme: config.scheme,
      providerIdentityVersion: 2,
      expiresAt: args.expiresAt,
    })
  } catch (error) {
    await deleteComposioAccount(link.connected_account_id).catch(() => {})
    throw error
  }

  return { state, authorizeUrl: redirect.href }
}

export async function stagedGenericComposioConnection(args: {
  pending: PersonalCredentialPendingOAuth
  teamName: string
}): Promise<NonNullable<PersonalCredentialPendingOAuth['staged']>> {
  const { pending } = args

  if (
    !pending.teamId ||
    !pending.toolkit ||
    !pending.composioAccountId ||
    !pending.composioAuthConfigId ||
    !pending.composioAuthScheme
  )
    throw new AppError(
      409,
      'composio_connection_binding_mismatch',
      "The connection didn't finish. Try connecting again.",
    )
  const account = await verifyGenericComposioAccount({
    accountId: pending.composioAccountId,
    userId: pending.userId,
    teamId: pending.teamId,
    toolkit: pending.toolkit,
    authConfigId: pending.composioAuthConfigId,
    authScheme: pending.composioAuthScheme,
  })

  return {
    providerUserId: account.id,
    login: null,
    teamId: pending.teamId,
    workspaceName: args.teamName,
    composioAccountId: account.id,
    toolkit: pending.toolkit,
    ...(pending.name ? { name: pending.name } : {}),
    composioAuthConfigId: pending.composioAuthConfigId,
    composioAuthScheme: pending.composioAuthScheme,
    providerIdentityVersion: 2,
    encryptedRefreshToken: null,
    accessTokenExpiresAt: null,
  }
}

/** A Connect Link for the member; Composio returns to callbackUrl when they finish. */
export async function createComposioLink(args: {
  provider: GoogleProvider
  composioUserId: string
  callbackUrl: string
}): Promise<{
  redirectUrl: string
  connectedAccountId: string
  authConfigId: string
  authScheme: string
}> {
  if (!googleComposioEnabled()) throw notConfigured(args.provider)
  const config = await resolveExactComposioAuthConfig({
    toolkitSlug: PROFILE[args.provider].toolkit,
    mode: 'managed_oauth',
  })

  if (config.status !== 'ready')
    throw new AppError(
      409,
      'composio_auth_config_not_ready',
      'Google needs setup before you can connect it',
    )
  const res = await call<{ redirect_url: string; connected_account_id: string }>(
    'POST',
    '/connected_accounts/link',
    {
      auth_config_id: config.id,
      user_id: args.composioUserId,
      callback_url: args.callbackUrl,
    },
  )

  return {
    redirectUrl: res.redirect_url,
    connectedAccountId: res.connected_account_id,
    authConfigId: config.id,
    authScheme: config.scheme,
  }
}

export type ComposioResult = { successful: boolean; data: unknown; error: string | null }

export function executeComposioTool(args: {
  tool: string
  connectedAccountId: string
  composioUserId: string
  arguments: Record<string, unknown>
  /** Exact catalog version. Generic business tools must always supply it. */
  version?: string
}): Promise<ComposioResult> {
  return call<ComposioResult>('POST', `/tools/execute/${args.tool}`, {
    connected_account_id: args.connectedAccountId,
    user_id: args.composioUserId,
    arguments: args.arguments,
    ...(args.version ? { version: args.version } : {}),
  })
}

/** Whether the member finished connecting, and the Google account they connected. */
export async function composioConnection(
  provider: GoogleProvider,
  connectedAccountId: string,
  composioUserId: string,
): Promise<{ login: string } | null> {
  if (!googleComposioEnabled()) throw notConfigured(provider)
  const account = await call<{ status?: string }>(
    'GET',
    `/connected_accounts/${encodeURIComponent(connectedAccountId)}`,
  )

  if (account.status !== 'ACTIVE') return null
  const profile = await executeComposioTool({
    tool: PROFILE[provider].tool,
    connectedAccountId,
    composioUserId,
    arguments: {},
  }).catch(() => null)
  const email = profile?.successful ? PROFILE[provider].email(profile.data) : null

  return { login: typeof email === 'string' && email ? email : 'Google account' }
}

/**
 * Deletes the connection, which stops it working at once. Not revoked at
 * Google: Composio's managed app is one Google client, so a revoke would also
 * end the member's other Composio connections, here and in other products.
 */
export async function deleteComposioAccount(connectedAccountId: string): Promise<void> {
  try {
    await call('DELETE', `/connected_accounts/${encodeURIComponent(connectedAccountId)}`)
  } catch (error) {
    const status =
      error instanceof AppError
        ? (error.details as { upstreamStatus?: number } | undefined)?.upstreamStatus
        : undefined

    if (status !== 404) throw error
  }
}

/** Starts connecting through a Connect Link, remembering the account it creates. */
export async function startComposioConnection(args: {
  provider: GoogleProvider
  userId: string
  teamId: string
  state: string
  redirectUri: string
  expiresAt: Date
}): Promise<{ authorizeUrl: string; state: string }> {
  const link = await createComposioLink({
    provider: args.provider,
    composioUserId: composioUserId(args.teamId, args.userId),
    callbackUrl: `${args.redirectUri}?state=${args.state}`,
  })

  await personalCredentialPendingOAuth().insertOne({
    _id: args.state,
    userId: args.userId,
    provider: args.provider,
    teamId: args.teamId,
    composioAccountId: link.connectedAccountId,
    toolkit: PROFILE[args.provider].toolkit,
    composioAuthConfigId: link.authConfigId,
    composioAuthScheme: link.authScheme,
    providerIdentityVersion: 2,
    expiresAt: args.expiresAt,
  })

  return { state: args.state, authorizeUrl: link.redirectUrl }
}

/**
 * The connection to stage once the member returns. Its account id comes from
 * the flow's start, never the callback URL, and Composio must report it active.
 */
export async function stagedComposioConnection(
  provider: GoogleProvider,
  accountId: string,
  pending: {
    userId: string
    teamId: string
    composioAuthConfigId?: string
    composioAuthScheme?: string
  },
  teamName: string,
): Promise<NonNullable<PersonalCredentialPendingOAuth['staged']>> {
  const { teamId } = pending
  const connection = await composioConnection(
    provider,
    accountId,
    composioUserId(teamId, pending.userId),
  )

  if (!connection) {
    throw new AppError(400, 'composio_not_connected', 'The Google account was not connected')
  }
  if (pending.composioAuthConfigId && pending.composioAuthScheme) {
    await verifyGenericComposioAccount({
      accountId,
      userId: pending.userId,
      teamId,
      toolkit: PROFILE[provider].toolkit,
      authConfigId: pending.composioAuthConfigId,
      authScheme: pending.composioAuthScheme,
    })
  }

  return {
    providerUserId: accountId,
    login: connection.login,
    teamId,
    workspaceName: teamName,
    composioAccountId: accountId,
    toolkit: PROFILE[provider].toolkit,
    ...(pending.composioAuthConfigId
      ? {
          composioAuthConfigId: pending.composioAuthConfigId,
          composioAuthScheme: pending.composioAuthScheme,
          providerIdentityVersion: 2 as const,
        }
      : {}),
    encryptedRefreshToken: null,
    accessTokenExpiresAt: null,
  }
}
