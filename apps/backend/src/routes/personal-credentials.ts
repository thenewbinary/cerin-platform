/* eslint-disable max-lines -- native token routes and the conversation-scoped Composio broker share one authorization context */
import { Hono } from 'hono'
import { z } from 'zod'

import type { AuthVariables } from '@/middleware/auth'
import type { PersonalCredentialProvider } from '@/models'

import { config } from '@/config'
import { credentialSource, getConversationBySessionId } from '@/lib/agent/db'
import {
  beginExternalUsageAttempt,
  EXTERNAL_UNIT_UPSTREAM_USD,
  settleExternalUsageAttempt,
} from '@/lib/billing/external-usage'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { requestBrokerApproval } from '@/lib/composio-broker-approval'
import {
  businessConnectorsEnabled,
  getComposioToolkit,
  getComposioToolPage,
  getExactComposioTool,
} from '@/lib/composio-catalog'
import { digestValue, redactArguments } from '@/lib/composio-tool-policy'
import {
  desktopCallbackExpiredResponse,
  desktopCallbackResponse,
} from '@/lib/desktop-callback-page'
import { AppError } from '@/lib/errors'
import { getCerinUserById } from '@/lib/identity'
import { isTokenRevoked } from '@/lib/internal-token/revocation'
import { logError } from '@/lib/observability'
import {
  claimPersonalCredential,
  deletePersonalCredential,
  listPersonalCredentials,
  googleCredentialFor,
  genericCredentialFor,
  personalGoogleTokenOf,
  personalOwnToken,
  stagePersonalCredentialOAuth,
  startPersonalCredentialOAuth,
} from '@/lib/personal-credentials'
import {
  composioToolProvider,
  composioUserId,
  executeComposioTool,
  verifyCompatibleGoogleComposioAccount,
  verifyGenericComposioAccount,
} from '@/lib/personal-credentials/composio'
import {
  mintComposioAttachmentHandle,
  redeemComposioAttachmentHandle,
} from '@/lib/personal-credentials/composio-downloads'
import { notConfigured, providerName } from '@/lib/personal-credentials/exchange'
import {
  googleComposioEnabled,
  isGoogleProvider,
  teamGoogleClient,
} from '@/lib/personal-credentials/google'
import { zv } from '@/lib/validate'
import { requireAuth } from '@/middleware/auth'
import {
  isComposioPersonalProvider,
  isGenericGoogleProvider,
  isNativePersonalProvider,
  isPersonalCredentialProvider,
  personalProviderForToolkit,
  toolkitForPersonalProvider,
} from '@/models'

// A member's own GitHub / Linear / Google grants. Only a signed-in user session reaches
// these: conversation tokens are not accepted by requireAuth, so an agent can
// never start, list or remove a Personal Credential.
export const personalCredentialRoutes = new Hono<{ Variables: AuthVariables }>()

// The approver's app claims the staged grant with its signed-in session.
const DESKTOP_RETURN = 'cerin://personal-credential'

function providerParam(value: string | undefined): PersonalCredentialProvider {
  if (!value || !isPersonalCredentialProvider(value)) {
    throw new AppError(
      404,
      'unsupported_personal_credential_provider',
      "This service isn't supported",
    )
  }

  return value
}

personalCredentialRoutes.get('/', requireAuth, async (c) =>
  c.json({ credentials: await listPersonalCredentials(c.get('userId')) }),
)

// Gmail / Google Drive name the team whose OAuth client to connect through.
personalCredentialRoutes.post('/:provider/start', requireAuth, async (c) => {
  const body = (await c.req.json().catch(() => null)) as { teamId?: unknown } | null
  const teamId = typeof body?.teamId === 'string' ? body.teamId : undefined

  return c.json(
    await startPersonalCredentialOAuth(
      c.get('userId'),
      providerParam(c.req.param('provider')),
      teamId,
    ),
  )
})

// The member's own app finishes a grant the callback staged, proving with the
// callback's one-time code that the approval reached it.
personalCredentialRoutes.post('/:provider/complete', requireAuth, async (c) => {
  const body = (await c.req.json().catch(() => null)) as { state?: unknown; code?: unknown } | null

  if (typeof body?.state !== 'string' || typeof body.code !== 'string') {
    throw new AppError(400, 'invalid_request', 'Body must include the callback state and code')
  }

  return c.json(
    await claimPersonalCredential(
      c.get('userId'),
      providerParam(c.req.param('provider')),
      body.state,
      body.code,
    ),
  )
})

personalCredentialRoutes.delete('/:provider', requireAuth, async (c) => {
  await deletePersonalCredential(
    c.get('userId'),
    providerParam(c.req.param('provider')),
    c.req.query('teamId'),
    c.req.query('connectionId'),
  )

  return c.body(null, 204)
})

// Public: the provider redirects the browser here. The state ties the code to
// the member who started the flow; it is single-use and expires in 10 minutes.
personalCredentialRoutes.get('/:provider/callback', async (c) => {
  c.header('Cache-Control', 'no-store')
  const provider = providerParam(c.req.param('provider'))
  const state = c.req.query('state') ?? ''
  const code = c.req.query('code') ?? ''
  // Composio returns with status and connected_account_id instead of a code.
  const composio = c.req.query('status')
  const error = c.req.query('error') ?? (composio === 'failed' ? 'access_denied' : undefined)
  const stateEcho: Record<string, string> = state ? { state } : {}
  const back = (params: Record<string, string>) =>
    desktopCallbackResponse(c, DESKTOP_RETURN, params)

  if (!state) return desktopCallbackExpiredResponse(c)
  if (error || (!code && composio !== 'success')) {
    return back({ provider, ...stateEcho, error: error ?? 'missing_code' })
  }
  try {
    return back({ provider, ...(await stagePersonalCredentialOAuth(provider, state, code)) })
  } catch (error) {
    logError('personal_credential.callback_failed', error, { provider })
    if (error instanceof AppError && error.code === 'invalid_state') {
      return desktopCallbackExpiredResponse(c)
    }

    return back({
      provider,
      ...stateEcho,
      error: error instanceof AppError ? error.code : 'exchange_failed',
    })
  }
})

// Mounted under /teams/:teamId for conversation tokens: the agent's handout of a
// member's own grant. It is always the session owner's own, and a teammate's
// message in that session gets none: a shared session may run on someone else's
// runtime, so the grant never leaves its owner's sessions. Every one follows the
// conversation's selection (personalCredentialIds) as connectors do; Google grants are
// also issued by this team's OAuth client (or Composio), GitHub and Linear need
// no team binding.
export const personalCredentialTokenRoutes = new Hono()

/** The conversation token's claims, when its owner is asking and selected `provider`. */
async function ownerClaims(authorization: string, provider: PersonalCredentialProvider) {
  const what = `Your own ${providerName(provider)} credential`
  const claims = authorization.startsWith('Bearer ')
    ? verifyPreviewMcpToken(authorization.slice('Bearer '.length))
    : null

  if (!claims || (await isTokenRevoked(claims))) {
    throw new AppError(403, 'forbidden', 'Only an agent conversation can use this handout')
  }
  // An exchanged token vends only the credentials it names; a member's own grants are not among them.
  if (claims.lim) {
    throw new AppError(403, 'forbidden', 'This token is limited to other credentials')
  }
  if (claims.hum && claims.sub !== claims.own) {
    throw new AppError(
      403,
      'personal_credential_owner_only',
      `${what} is only available in conversations you own`,
    )
  }
  const conversation = await getConversationBySessionId(claims.sid)
  const access = conversation && (await credentialSource(conversation)).credentialAccess
  const ids = access?.personalCredentialIds

  // All includes grants connected after this selection was saved. The provider
  // lookup below still requires a live grant belonging to this owner and team.
  // Only the four pre-existing aliases retain absent-list reach. A new generic
  // Composio provider must be explicitly selected or covered by All.
  if (
    conversation?.userId !== claims.own ||
    (!access?.allCredentials &&
      (ids ? !ids.includes(provider) : !isNativePersonalProvider(provider)))
  ) {
    throw new AppError(
      403,
      'personal_credential_not_selected',
      `${what} is not selected for this conversation`,
    )
  }

  return claims
}

function legacyGoogleToolProvider(tool: string) {
  return composioToolProvider(tool)
}

const notConnected = (name: string) =>
  new AppError(
    404,
    'personal_credential_not_connected',
    `This member hasn't connected ${name}. They can connect it in Connectors.`,
  )

const handedOut = (personal: { token: string; expiresAt: Date | null; login: string }) => ({
  token: personal.token,
  expiresAt: personal.expiresAt?.toISOString() ?? null,
  login: personal.login,
})

personalCredentialTokenRoutes.get('/:provider/token', async (c) => {
  const provider = providerParam(c.req.param('provider'))
  const authorization = c.req.header('Authorization') ?? ''

  if (isGenericGoogleProvider(provider)) {
    throw new AppError(
      400,
      'duplicate_generic_provider',
      'Use the existing Google connection instead',
    )
  }

  if (provider === 'github') {
    const claims = await ownerClaims(authorization, provider)
    const personal = await personalOwnToken(claims.own, provider, c.req.query('connectionId'))

    if (!personal) throw notConnected(providerName(provider))
    const owner = await getCerinUserById(claims.own)

    return c.json({
      ...handedOut(personal),
      accountLogin: personal.login,
      actor: { kind: 'personal', login: personal.login },
      commitCoAuthor: owner ? { name: owner.name, email: owner.email } : null,
    })
  }
  if (!isGoogleProvider(provider)) {
    await ownerClaims(authorization, provider)
    throw new AppError(
      409,
      'personal_credential_via_composio',
      'This connection has no raw token. Run its tools with POST /teams/:teamId/composio/execute',
    )
  }
  const claims = await ownerClaims(authorization, provider)
  // The conversation token is only valid under its own /teams/:teamId.
  const teamId = claims.tid

  const credential = await googleCredentialFor(
    claims.own,
    provider,
    teamId,
    c.req.query('connectionId'),
  )

  if (credential?.composioAccountId) {
    throw new AppError(
      409,
      'personal_credential_via_composio',
      'This member connected through Composio: run Google tools with POST /teams/:teamId/composio/execute',
    )
  }
  // Without a grant, direct OAuth still needs team setup before connecting can work.
  if ((credential || !googleComposioEnabled()) && !(await teamGoogleClient(teamId))) {
    throw new AppError(
      409,
      'google_oauth_client_not_configured',
      'This team has not added a Google OAuth client. An administrator can add one in Team settings.',
    )
  }
  if (!credential) throw notConnected(providerName(provider))
  const personal = await personalGoogleTokenOf(credential)

  if (!personal) throw notConnected(providerName(provider))

  return c.json(handedOut(personal))
})

// Mounted under /teams/:teamId for conversation tokens: lists and runs tools
// through the session owner's own Composio connection in this team.
export const composioRoutes = new Hono()

const executeSchema = z
  .object({
    tool: z.string().max(100),
    arguments: z.record(z.string(), z.unknown()).default({}),
    // Which of the member's connected accounts to run as; optional only while there is one.
    connectionId: z.string().max(40).optional(),
  })
  .strict()

composioRoutes.get('/tools', async (c) => {
  const providerId = providerParam(c.req.query('providerId'))

  if (isGenericGoogleProvider(providerId))
    throw new AppError(
      400,
      'duplicate_generic_provider',
      'Use the existing Google connection instead',
    )
  await ownerClaims(c.req.header('Authorization') ?? '', providerId)
  const limitRaw = c.req.query('limit')
  const limit = limitRaw ? Number(limitRaw) : undefined

  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 100))
    throw new AppError(400, 'invalid_limit', 'limit must be between 1 and 100')

  return c.json(
    await getComposioToolPage({
      providerId,
      q: c.req.query('query'),
      limit,
      cursor: c.req.query('cursor'),
    }),
  )
})

composioRoutes.post('/execute', zv('json', executeSchema), async (c) => {
  const { tool, arguments: args, connectionId } = c.req.valid('json')
  const legacyProvider = legacyGoogleToolProvider(tool)

  if (legacyProvider) {
    const claims = await ownerClaims(c.req.header('Authorization') ?? '', legacyProvider)

    if (!claims.tid) throw new AppError(403, 'team_required', 'This request needs a team')
    const credential = await googleCredentialFor(
      claims.own,
      legacyProvider,
      claims.tid,
      connectionId,
      true,
    )

    if (!credential?.composioAccountId) throw notConnected(providerName(legacyProvider))
    if (!googleComposioEnabled()) throw notConfigured(legacyProvider)
    const toolkit = toolkitForPersonalProvider(legacyProvider)

    if (!toolkit) throw new AppError(400, 'invalid_provider', 'Invalid Google provider')
    await verifyCompatibleGoogleComposioAccount({
      accountId: credential.composioAccountId,
      userId: claims.own,
      teamId: claims.tid,
      toolkit,
      pinnedAuthConfigId: credential.composioAuthConfigId ?? null,
      pinnedAuthScheme: credential.composioAuthScheme ?? null,
    })
    const checked = await getExactComposioTool(tool)

    if (checked.toolkit !== toolkit)
      throw new AppError(
        409,
        'action_changed',
        'The tool changed before it ran, so nothing was done. Try again',
      )

    const attempt = await beginExternalUsageAttempt({
      teamId: claims.tid,
      userId: claims.own,
      sessionId: claims.sid,
      provider: 'composio',
      operation: tool,
      estimatedUpstreamCostUsd: EXTERNAL_UNIT_UPSTREAM_USD.composio,
    })
    let result: Awaited<ReturnType<typeof executeComposioTool>>

    try {
      result = await executeComposioTool({
        tool,
        connectedAccountId: credential.composioAccountId,
        composioUserId: composioUserId(claims.tid, claims.own),
        arguments: args,
        version: checked.description.toolkitVersion,
      })
    } catch (err) {
      await settleExternalUsageAttempt({
        attemptId: attempt.attemptId,
        teamId: claims.tid,
        succeeded: false,
        upstreamCostUsd: 0,
        startedAtMs: attempt.startedAtMs,
      })
      throw err
    }

    await settleExternalUsageAttempt({
      attemptId: attempt.attemptId,
      teamId: claims.tid,
      succeeded: result.successful,
      upstreamCostUsd: EXTERNAL_UNIT_UPSTREAM_USD.composio,
      httpStatus: 200,
      startedAtMs: attempt.startedAtMs,
    })

    const receipt = await mintComposioAttachmentHandle({
      teamId: claims.tid,
      ownerUserId: claims.own,
      sessionId: claims.sid,
      provider: legacyProvider,
      connectionId: credential._id.toHexString(),
      tool,
      result,
    }).catch(() => null)

    return c.json(receipt ? { ...result, _cerinDownload: receipt } : result)
  }

  if (!/^[A-Z0-9_]{1,100}$/u.test(tool))
    throw new AppError(400, 'tool_not_allowed', 'Invalid tool identifier')
  if (!businessConnectorsEnabled())
    throw new AppError(404, 'connector_not_found', 'Connector not found')
  if (
    tool.startsWith('GMAIL_DELETE_') ||
    (tool.startsWith('GOOGLECALENDAR_') && !composioToolProvider(tool))
  )
    throw new AppError(400, 'tool_not_allowed', "Personal connections can't use this Google tool")

  const exact = await getExactComposioTool(tool)
  const provider = personalProviderForToolkit(exact.toolkit)

  if (!provider.startsWith('composio:'))
    throw new AppError(
      400,
      'tool_not_allowed',
      "This tool can't run here. Find supported tools with GET /teams/:teamId/composio/tools",
    )
  if (toolkitForPersonalProvider(provider) === null)
    throw new AppError(400, 'invalid_provider', "This tool isn't part of a supported service")
  const claims = await ownerClaims(c.req.header('Authorization') ?? '', provider)

  if (!claims.tid) throw new AppError(403, 'team_required', 'This request needs a team')

  if (!isComposioPersonalProvider(provider))
    throw new AppError(400, 'invalid_provider', "This tool isn't part of a supported service")
  const credential = await genericCredentialFor(claims.own, provider, claims.tid, connectionId)

  if (!credential?.composioAccountId) throw notConnected(providerName(provider))
  if (
    credential.toolkit !== exact.toolkit ||
    !credential.composioAuthConfigId ||
    !credential.composioAuthScheme
  )
    throw new AppError(
      409,
      'composio_connection_binding_mismatch',
      'Reconnect this account in Connectors',
    )
  if (!config.byos.composio.apiKey) throw notConfigured(provider)

  const verifyBoundAccount = () =>
    verifyGenericComposioAccount({
      accountId: credential.composioAccountId!,
      userId: claims.own,
      teamId: claims.tid,
      toolkit: exact.toolkit,
      authConfigId: credential.composioAuthConfigId!,
      authScheme: credential.composioAuthScheme!,
    })

  await verifyBoundAccount()

  if (exact.description.availability === 'server_denied') {
    throw new AppError(
      403,
      'tool_policy_denied',
      exact.description.denyReasonCode === 'money_movement'
        ? "Actions that move money can't run through business connections"
        : "This action can't run through business connections",
    )
  }

  if (exact.description.availability === 'approval_required') {
    // The card label is presentation only. Exact tool metadata and the connection
    // already govern this action, so a missing catalog row falls back to no app name.
    const connector = await getComposioToolkit(provider, claims.own, claims.tid).catch(() => null)
    const accountLabel =
      connector?.connectedAccounts.find((account) => account.id === credential._id.toHexString())
        ?.label ??
      credential.login ??
      null
    const actionDigest = digestValue({
      userId: claims.own,
      conversationOwnerUserId: claims.own,
      sessionId: claims.sid,
      teamId: claims.tid,
      connectionId: credential._id.toHexString(),
      providerId: provider,
      toolkit: exact.toolkit,
      tool,
      toolkitVersion: exact.description.toolkitVersion,
      schemaDigest: exact.description.schemaDigest,
      policyVersion: exact.description.policyVersion,
      riskClass: exact.description.riskClass,
      arguments: args,
    })
    const expiresAt = Date.now() + 2 * 60_000
    const approval = await requestBrokerApproval(
      {
        userId: claims.own,
        conversationOwnerUserId: claims.own,
        teamId: claims.tid,
        sessionId: claims.sid,
        locale: 'en-US',
      },
      {
        binding: {
          userId: claims.own,
          conversationOwnerUserId: claims.own,
          sessionId: claims.sid,
          teamId: claims.tid,
          connectionId: credential._id.toHexString(),
          providerId: provider,
          toolkit: exact.toolkit,
          tool,
          toolkitVersion: exact.description.toolkitVersion,
          schemaDigest: exact.description.schemaDigest,
          policyVersion: exact.description.policyVersion,
          riskClass: exact.description.riskClass,
          actionDigest,
          expiresAt,
        },
        displayName: exact.description.name,
        appName: connector?.displayName ?? '',
        accountLabel,
        riskClass: exact.description.riskClass as 'write' | 'publish',
        details: JSON.stringify(redactArguments(args)).slice(0, 2_000),
      },
    )

    if (approval.status === 'unavailable')
      throw new AppError(
        403,
        'approval_unavailable',
        "This action needs approval in an open conversation, so it didn't run",
      )
    if (approval.status === 'denied')
      throw new AppError(403, 'approval_denied', "The action wasn't approved, so it didn't run")
    if (approval.status === 'expired')
      throw new AppError(403, 'approval_expired', 'The approval expired before the action ran')
  }

  const current = await getExactComposioTool(tool)
  const approvalBindingUnchanged =
    current.toolkit === exact.toolkit &&
    current.description.toolkitVersion === exact.description.toolkitVersion &&
    current.description.schemaDigest === exact.description.schemaDigest &&
    current.description.policyVersion === exact.description.policyVersion &&
    current.description.riskClass === exact.description.riskClass

  if (!approvalBindingUnchanged)
    throw new AppError(
      409,
      'action_changed',
      'The tool changed before it ran, so nothing was done. Try again',
    )
  await verifyBoundAccount()

  const attempt = await beginExternalUsageAttempt({
    teamId: claims.tid,
    userId: claims.own,
    sessionId: claims.sid,
    provider: 'composio',
    operation: tool,
    estimatedUpstreamCostUsd: EXTERNAL_UNIT_UPSTREAM_USD.composio,
  })
  let result: Awaited<ReturnType<typeof executeComposioTool>>

  try {
    result = await executeComposioTool({
      tool,
      connectedAccountId: credential.composioAccountId,
      composioUserId: composioUserId(claims.tid, claims.own),
      arguments: args,
      version: current.description.toolkitVersion,
    })
  } catch (err) {
    await settleExternalUsageAttempt({
      attemptId: attempt.attemptId,
      teamId: claims.tid,
      succeeded: false,
      upstreamCostUsd: 0,
      startedAtMs: attempt.startedAtMs,
    })
    throw err
  }

  await settleExternalUsageAttempt({
    attemptId: attempt.attemptId,
    teamId: claims.tid,
    succeeded: result.successful,
    upstreamCostUsd: EXTERNAL_UNIT_UPSTREAM_USD.composio,
    httpStatus: 200,
    startedAtMs: attempt.startedAtMs,
  })

  const receipt = await mintComposioAttachmentHandle({
    teamId: claims.tid,
    ownerUserId: claims.own,
    sessionId: claims.sid,
    provider,
    connectionId: credential._id.toHexString(),
    tool,
    result,
  }).catch(() => null)

  return c.json({
    executed: true,
    result,
    ...(receipt ? { _cerinDownload: receipt } : {}),
  })
})

composioRoutes.get('/downloads/:handleId', async (c) => {
  const handleId = c.req.param('handleId')

  if (!/^[A-Za-z0-9_-]{16,128}$/u.test(handleId)) {
    throw new AppError(400, 'invalid_handle', 'Invalid attachment download handle.')
  }
  const authHeader = c.req.header('Authorization') ?? ''
  const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
  const claims = rawToken ? verifyPreviewMcpToken(rawToken) : null

  if (!claims?.own || !claims.tid) {
    throw new AppError(401, 'unauthorized', 'A valid conversation token is required.')
  }
  if (await isTokenRevoked(claims)) {
    throw new AppError(401, 'unauthorized', 'Token has been revoked.')
  }
  const downloaded = await redeemComposioAttachmentHandle({
    handleId,
    teamId: claims.tid,
    ownerUserId: claims.own,
    sessionId: claims.sid,
    verifyAccess: async (provider, connectionId) => {
      await ownerClaims(authHeader, provider as PersonalCredentialProvider)
      const active =
        provider === 'gmail' || provider === 'google-drive' || provider === 'google-calendar'
          ? await googleCredentialFor(claims.own, provider, claims.tid, connectionId, true)
          : await genericCredentialFor(
              claims.own,
              provider as `composio:${string}`,
              claims.tid,
              connectionId,
            )

      if (!active?.composioAccountId) throw notConnected(providerName(provider as PersonalCredentialProvider))
    },
  })

  return new Response(new Uint8Array(downloaded.body), {
    status: 200,
    headers: {
      'content-type': downloaded.mimeType,
      'content-disposition': `attachment; filename="${downloaded.fileName}"`,
      'cache-control': 'no-store',
    },
  })
})
