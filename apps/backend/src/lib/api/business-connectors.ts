import { z } from 'zod'

import type { ApiOperation } from './registry'
import type { PersonalCredentialProvider } from '@/models/personal-credential-providers'

import { isPersonalCredentialProvider } from '@/models/personal-credential-providers'

const providerId = z
  .string()
  .min(1)
  .max(110)
  .refine(isPersonalCredentialProvider, 'Unsupported Personal Credential provider')
const group = z.enum([
  'social',
  'finance',
  'accounting',
  'crm',
  'files',
  'productivity',
  'commerce',
  'support',
  'other',
])
const scope = z.enum(['business', 'all'])
const statusReason = z.enum([
  'auth_config_ambiguous',
  'auth_config_missing',
  'auth_mode_unsupported',
  'dcr_not_smoke_tested',
  'catalog_stale',
  'source_unavailable',
])
const catalogEntry = z.object({
  providerId,
  toolkit: z.string().min(1).max(100),
  source: z.literal('composio'),
  ownership: z.literal('personal'),
  displayName: z.string().max(80),
  description: z.string().max(200),
  group,
  groupLabelKey: group,
  categories: z.array(z.object({ id: z.string(), name: z.string() })),
  status: z.enum(['connected', 'available', 'setup_required', 'unavailable']),
  statusReasonCode: statusReason.nullable(),
  statusDetail: z.string().max(300).nullable(),
  connect: z.object({
    mode: z.enum(['managed_oauth', 'hosted_api_key', 'dcr_oauth']).nullable(),
    action: z.enum(['connect', 'add_another', 'manage', 'details', 'none']),
    conditional: z.boolean(),
    canAddAnother: z.boolean(),
    setupUrl: z.string().url().nullable(),
  }),
  connectedAccounts: z.array(
    z.object({
      id: z.string(),
      label: z.string().max(80),
      status: z.enum(['active', 'needs_attention', 'unknown']),
    }),
  ),
  capability: z.object({
    tools: z.number().int().nonnegative(),
    read: z.number().int().nonnegative().nullable(),
    approvalRequired: z.number().int().nonnegative().nullable(),
    serverDenied: z.number().int().nonnegative().nullable(),
    summary: z.enum(['data_access', 'writes_need_approval', 'limited', 'unavailable', 'unknown']),
  }),
  collision: z.object({
    nativeServiceKey: z.string().nullable(),
    nativePersonalProvider: z.boolean(),
  }),
  keywords: z.string().max(300),
  rank: z.number().int().nonnegative(),
  iconKey: z.string().nullable(),
  logoUrl: z.string().max(256).nullable(),
})
const catalogResponse = z.object({
  enabled: z.boolean(),
  scope,
  entries: z.array(catalogEntry),
  groups: z.array(z.object({ id: group, labelKey: group, count: z.number().int() })),
  nextCursor: z.string().nullable(),
  stale: z.boolean(),
  revision: z.string(),
})
const catalogQuery = z.object({
  q: z.string().max(80).optional(),
  scope: scope.optional(),
  group: group.optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
  cursor: z.string().optional(),
})
const tool = z.object({
  slug: z.string(),
  name: z.string().max(100),
  description: z.string().max(300),
  riskClass: z.enum([
    'read',
    'write',
    'publish',
    'money',
    'destructive',
    'credential_export',
    'permission_change',
    'unknown',
  ]),
  availability: z.enum(['allowed', 'approval_required', 'server_denied']),
  denyReasonCode: z
    .enum([
      'money_movement',
      'destructive',
      'credential_export',
      'permission_change',
      'unknown_policy',
    ])
    .nullable(),
  toolkitVersion: z.string(),
  schemaDigest: z.string(),
  policyVersion: z.string(),
})
const toolPage = z.object({
  providerId,
  toolkit: z.string(),
  entries: z.array(tool),
  counts: z.object({
    tools: z.number().int().nonnegative(),
    read: z.number().int().nonnegative(),
    approvalRequired: z.number().int().nonnegative(),
    serverDenied: z.number().int().nonnegative(),
  }),
  nextCursor: z.string().nullable(),
  stale: z.boolean(),
})
const pathProvider = z.object({ providerId })
const teamPath = z.object({ teamId: z.string().min(1) })
const teamProviderPath = z.object({ teamId: z.string().min(1), providerId })
const personalConnection = z.object({
  id: z.string(),
  provider: providerId,
  toolkit: z.string().nullable(),
  name: z.string().optional(),
  login: z.string().nullable(),
  workspaceName: z.string().nullable().optional(),
  teamId: z.string().nullable(),
  connectedAt: z.string(),
  status: z.enum(['active', 'needs_attention', 'unknown']),
  completed: z.literal(true),
})
const executeRequest = z
  .object({
    tool: z.string().min(1).max(100),
    arguments: z.record(z.string(), z.unknown()).default({}),
    connectionId: z.string().max(40).optional(),
  })
  .strict()
const executeResponse = z.union([
  z.object({ executed: z.literal(true), result: z.unknown() }),
  z.object({
    successful: z.boolean(),
    data: z.unknown(),
    error: z.string().nullable(),
  }),
])

export const businessConnectorApiOperations = [
  {
    operationId: 'teams.businessConnectors.list',
    method: 'get',
    path: '/teams/{teamId}/connectors/catalog',
    tags: ['Connectors'],
    summary: 'Search the business connector catalog',
    description:
      'Return one bounded page of Composio toolkit discovery and this member team connection state.',
    auth: 'bearer',
    pathSchema: teamPath,
    querySchema: catalogQuery,
    responseSchema: catalogResponse,
  },
  {
    operationId: 'teams.businessConnectors.tools.list',
    method: 'get',
    path: '/teams/{teamId}/connectors/catalog/{providerId}/tools',
    tags: ['Connectors'],
    summary: 'List a business connector toolkit tools',
    description: 'Return a bounded tool page with server-owned availability and risk metadata.',
    auth: 'bearer',
    pathSchema: teamProviderPath,
    querySchema: z.object({
      q: z.string().max(80).optional(),
      limit: z.coerce.number().int().min(1).max(100).optional(),
      cursor: z.string().optional(),
    }),
    responseSchema: toolPage,
  },
  {
    operationId: 'personalCredentials.list',
    method: 'get',
    path: '/personal-credentials',
    tags: ['Personal credentials'],
    summary: 'List own Personal Credentials',
    description: 'List the signed-in member own native and business connections.',
    auth: 'bearer',
    responseSchema: z.object({ credentials: z.array(personalConnection) }),
  },
  {
    operationId: 'personalCredentials.start',
    method: 'post',
    path: '/personal-credentials/{providerId}/start',
    tags: ['Personal credentials'],
    summary: 'Start a Personal Credential authorization',
    description: 'Return a hosted provider URL for the exact requested provider.',
    auth: 'bearer',
    pathSchema: pathProvider,
    requestSchema: z.object({ teamId: z.string().optional() }).strict(),
    responseSchema: z.object({ authorizeUrl: z.string().url(), state: z.string() }),
  },
  {
    operationId: 'personalCredentials.complete',
    method: 'post',
    path: '/personal-credentials/{providerId}/complete',
    tags: ['Personal credentials'],
    summary: 'Complete a Personal Credential authorization',
    description: 'Claim a staged grant with the one-time callback code.',
    auth: 'bearer',
    pathSchema: pathProvider,
    requestSchema: z.object({ state: z.string(), code: z.string() }).strict(),
    responseSchema: personalConnection,
  },
  {
    operationId: 'agentSessions.composioTools.list',
    method: 'get',
    path: '/teams/{teamId}/composio/tools',
    tags: ['Composio'],
    summary: 'Search selected Composio tools',
    description: 'List tools for a selected Personal Credential provider.',
    auth: 'bearer',
    pathSchema: teamPath,
    querySchema: z.object({
      providerId,
      query: z.string().max(80).optional(),
      limit: z.coerce.number().int().min(1).max(100).optional(),
      cursor: z.string().optional(),
    }),
    responseSchema: toolPage,
  },
  {
    operationId: 'teams.composio.execute',
    method: 'post',
    path: '/teams/{teamId}/composio/execute',
    tags: ['Composio'],
    summary: 'Execute one selected Composio tool',
    description:
      'Reads execute immediately. Writes and publication require exact-action approval. Money, destruction, credential export, permission changes and unknown tools are denied.',
    auth: 'bearer',
    pathSchema: teamPath,
    requestSchema: executeRequest,
    responseSchema: executeResponse,
  },
] as const satisfies readonly ApiOperation[]

export type BusinessConnectorProviderId = PersonalCredentialProvider
