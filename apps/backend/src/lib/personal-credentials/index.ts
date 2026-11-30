/* eslint-disable max-lines -- one public lifecycle assembles exact pending, callback, and claim semantics */
// Personal Credentials: a member's own GitHub / Google grant. Connect,
// list and disconnect live here; the agent-facing handout is in ./handout.
import { createHash, randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import {
  stagedComposioConnection,
  stagedGenericComposioConnection,
  startComposioConnection,
  startGenericComposioConnection,
} from './composio'
import { callbackUrl, exchangeGrant, notConfigured } from './exchange'
import { GOOGLE_PROVIDERS, googleComposioEnabled, googleTeamFor, isGoogleProvider } from './google'
import { pkceFlow } from './pkce'
import { revokeQuietly } from './revoke'
import { seal } from './seal'

import type { PersonalCredentialPendingOAuth, PersonalCredentialProvider } from '@/models'

import { config } from '@/config'
import {
  businessConnectorsEnabled,
  cachedComposioToolkitName,
  getComposioToolkit,
  safeComposioToolkitName,
} from '@/lib/composio-catalog'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import {
  GOOGLE_TOOLKIT_TO_PROVIDER,
  isComposioPersonalProvider,
  isToolkitSlug,
  personalCredentialPendingOAuth,
  personalCredentials,
  toolkitForPersonalProvider,
} from '@/models'

const PENDING_TTL_MS = 10 * 60 * 1000

export type PersonalCredentialSummary = {
  /** The connection's own id: what a tool call names when a member has several accounts. */
  id: string
  provider: PersonalCredentialProvider
  /** Safe generic provider display name; omitted for native credentials and when unknown. */
  name?: string
  login: string | null
  workspaceName: string | null
  /** Gmail / Google Drive: the team whose OAuth client issued the grant. */
  teamId: string | null
  connectedAt: string
  toolkit: string | null
  status: 'unknown'
  completed: true
}

export async function listPersonalCredentials(
  userId: string,
): Promise<PersonalCredentialSummary[]> {
  const docs = await personalCredentials()
    .find(
      { userId },
      {
        projection: {
          provider: 1,
          login: 1,
          workspaceName: 1,
          teamId: 1,
          toolkit: 1,
          name: 1,
          createdAt: 1,
        },
      },
    )
    .toArray()

  return docs.map((doc) => {
    const toolkit = doc.toolkit ?? toolkitForPersonalProvider(doc.provider)
    const name =
      doc.provider.startsWith('composio:') && toolkit
        ? (safeComposioToolkitName(doc.name) ?? cachedComposioToolkitName(toolkit))
        : null

    return {
      id: doc._id.toHexString(),
      provider: doc.provider,
      ...(name ? { name } : {}),
      login: doc.login,
      workspaceName: doc.workspaceName ?? null,
      teamId: doc.teamId ?? null,
      connectedAt: doc.createdAt.toISOString(),
      toolkit,
      status: 'unknown' as const,
      completed: true as const,
    }
  })
}

export async function startPersonalCredentialOAuth(
  userId: string,
  provider: PersonalCredentialProvider,
  requestedTeamId?: string,
): Promise<{ authorizeUrl: string; state: string }> {
  const redirectUri = callbackUrl(provider)
  const state = randomBytes(24).toString('base64url')
  const expiresAt = new Date(Date.now() + PENDING_TTL_MS)

  if (isComposioPersonalProvider(provider)) {
    const toolkit = toolkitForPersonalProvider(provider)

    if (!toolkit || !isToolkitSlug(toolkit) || toolkit in GOOGLE_TOOLKIT_TO_PROVIDER)
      throw new AppError(
        400,
        'duplicate_generic_provider',
        'Use the existing Google connection instead',
      )
    if (!businessConnectorsEnabled())
      throw new AppError(404, 'connector_not_found', 'Connector not found')
    if (!requestedTeamId || !(await getTeamMembership(userId, requestedTeamId)))
      throw new AppError(403, 'forbidden', 'Connect this service from a team you belong to')
    if (!config.byos.composio.apiKey || !redirectUri) throw notConfigured(provider)
    const item = await getComposioToolkit(provider, userId, requestedTeamId)

    if (!item.connect.mode || item.status === 'setup_required' || item.status === 'unavailable') {
      throw new AppError(
        409,
        'composio_service_not_ready',
        item.statusDetail ?? "Cerin can't connect to this app yet",
      )
    }

    return startGenericComposioConnection({
      provider,
      toolkit,
      mode: item.connect.mode,
      userId,
      teamId: requestedTeamId,
      displayName: item.displayName,
      redirectUri,
      expiresAt,
    })
  }

  const teamId = isGoogleProvider(provider)
    ? await googleTeamFor(userId, requestedTeamId)
    : undefined
  const flow = await pkceFlow(provider, teamId)

  // A team without its own Google client connects through Composio, which
  // googleTeamFor has checked is configured.
  if (isGoogleProvider(provider) && teamId && flow && !flow.client) {
    if (!redirectUri) throw notConfigured(provider)

    return startComposioConnection({ provider, userId, teamId, state, redirectUri, expiresAt })
  }
  if (flow) {
    if (!flow.client || !redirectUri || !flow.key) throw notConfigured(provider)
    const verifier = randomBytes(32).toString('base64url')
    const codeChallenge = createHash('sha256').update(verifier).digest('base64url')

    await personalCredentialPendingOAuth().insertOne({
      _id: state,
      userId,
      provider,
      ...(teamId ? { teamId } : {}),
      encryptedCodeVerifier: seal(provider, verifier),
      expiresAt,
    })

    return {
      state,
      authorizeUrl: flow.authorizeUrl({
        clientId: flow.client.clientId,
        redirectUri,
        state,
        codeChallenge,
      }),
    }
  }
  throw notConfigured(provider)
}

/**
 * The browser callback: exchanges the code and stages the grant. Saving it
 * straight away would trust whoever approved at the provider, so it waits for
 * claimPersonalCredential: only the approver's own app gets the one-time code,
 * and claiming also needs the session of the member who started the flow.
 */
export async function stagePersonalCredentialOAuth(
  provider: PersonalCredentialProvider,
  state: string,
  code: string,
): Promise<{ state: string; code: string }> {
  const pending = await personalCredentialPendingOAuth().findOneAndDelete({
    _id: state,
    provider,
    staged: { $exists: false },
    expiresAt: { $gt: new Date() },
  })

  if (!pending) {
    throw new AppError(
      400,
      'invalid_state',
      'This authorization request expired or was already used',
    )
  }
  const teamId = pending.teamId
  // Membership can end between starting the flow and approving it. Checked
  // before the code is exchanged, so a departed member's approval grants
  // nothing and stages nothing.
  const membership = teamId ? await getTeamMembership(pending.userId, teamId) : null

  if (teamId && !membership) {
    throw new AppError(
      403,
      'forbidden',
      'You are no longer a member of this team, so its Google credentials cannot be connected',
    )
  }
  const staged =
    pending.providerIdentityVersion === 2 &&
    isComposioPersonalProvider(provider) &&
    pending.toolkit &&
    teamId &&
    membership
      ? await stagedGenericComposioConnection({ pending, teamName: membership.team.name })
      : pending.composioAccountId && teamId && membership && isGoogleProvider(provider)
        ? await stagedComposioConnection(
            provider,
            pending.composioAccountId,
            {
              userId: pending.userId,
              teamId,
              composioAuthConfigId: pending.composioAuthConfigId,
              composioAuthScheme: pending.composioAuthScheme,
            },
            membership.team.name,
          )
        : await exchangeGrant(provider, pending, code, membership)
  const claimCode = randomBytes(24).toString('base64url')

  await personalCredentialPendingOAuth().insertOne({
    _id: state,
    userId: pending.userId,
    provider,
    codeHash: sha256(claimCode),
    staged,
    expiresAt: new Date(Date.now() + PENDING_TTL_MS),
  })

  return { state, code: claimCode }
}

/** Saves a staged grant for the member who started it, given the callback's one-time code. */
export async function claimPersonalCredential(
  userId: string,
  provider: PersonalCredentialProvider,
  state: string,
  code: string,
): Promise<PersonalCredentialSummary> {
  const ready = await personalCredentialPendingOAuth().findOneAndDelete({
    _id: state,
    provider,
    userId,
    codeHash: sha256(code),
    expiresAt: { $gt: new Date() },
  })

  if (!ready?.staged) {
    throw new AppError(404, 'oauth_not_ready', 'No approved connection is waiting for this request')
  }
  if (
    ready.staged.composioAccountId &&
    (isComposioPersonalProvider(provider) ? !config.byos.composio.apiKey : !googleComposioEnabled())
  )
    throw notConfigured(provider)
  const now = new Date()
  // Switching between a team-client grant and a Composio connection drops the other's fields.
  const other: Record<string, ''> = ready.staged.composioAccountId
    ? { encryptedAccessToken: '' }
    : {
        composioAccountId: '',
        toolkit: '',
        composioAuthConfigId: '',
        composioAuthScheme: '',
        providerIdentityVersion: '',
      }
  // Reconnecting replaces only the same account: its provider id, or for Composio (whose
  // connected-account id is new each time) its login. Another account of the member is kept.
  const same =
    ready.staged.providerIdentityVersion === 2 && isComposioPersonalProvider(provider)
      ? { providerUserId: ready.staged.providerUserId }
      : ready.staged.composioAccountId
        ? { login: ready.staged.login, composioAccountId: { $exists: true } }
        : { providerUserId: ready.staged.providerUserId }
  const newId = new ObjectId()
  const previous = await personalCredentials().findOneAndUpdate(
    {
      userId,
      provider,
      ...(ready.staged.teamId ? { teamId: ready.staged.teamId } : {}),
      ...same,
    },
    {
      $set: { ...ready.staged, updatedAt: now },
      $unset: other,
      $setOnInsert: { _id: newId, createdAt: now },
    },
    { upsert: true, returnDocument: 'before' },
  )

  // Google revokes a member's whole grant to one client, so a replaced Google
  // grant (always the same team's client) is left alone: revoking it would end
  // the new one. A replaced Composio connection is its own and is deleted.
  const replacedConnection =
    previous?.composioAccountId && previous.composioAccountId !== ready.staged.composioAccountId

  if (previous && (!isGoogleProvider(provider) || replacedConnection)) void revokeQuietly(previous)

  return {
    id: (previous?._id ?? newId).toHexString(),
    provider,
    login: ready.staged.login,
    workspaceName: ready.staged.workspaceName ?? null,
    teamId: ready.staged.teamId ?? null,
    connectedAt: (previous?.createdAt ?? now).toISOString(),
    toolkit: ready.staged.toolkit ?? toolkitForPersonalProvider(provider),
    status: 'unknown',
    completed: true,
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export { deleteAllPersonalCredentials, deletePersonalCredential } from './revoke'
export {
  ownPersonalCredentialOptions,
  personalCredentialSubjectFor,
  personalGithubToken,
  personalOwnToken,
  googleCredentialFor,
  genericCredentialFor,
  personalGoogleToken,
  personalGoogleTokenOf,
} from './handout'
export type { PersonalToken } from './handout'
