/* eslint-disable max-lines -- cohesive catalog cache, normalization, paging, and tool policy projection */
import { Buffer } from 'node:buffer'

import type { ComposioAuthConfigRecord, ComposioGenericAuthMode } from '@/lib/composio'
import type { ComposioToolPolicyDecision } from '@/lib/composio-tool-policy'
import type { PersonalCredentialProvider } from '@/models'

import { config } from '@/config'
import { composioRequest, listComposioAuthConfigs } from '@/lib/composio'
import { classifyComposioTool, digestValue } from '@/lib/composio-tool-policy'
import { AppError } from '@/lib/errors'
import { composioToolProvider } from '@/lib/personal-credentials/composio'
import {
  GOOGLE_TOOLKIT_TO_PROVIDER,
  isToolkitSlug,
  personalProviderForToolkit,
  toolkitForPersonalProvider,
  personalCredentials,
} from '@/models'

export type BusinessGroupId =
  | 'social'
  | 'finance'
  | 'accounting'
  | 'crm'
  | 'files'
  | 'productivity'
  | 'commerce'
  | 'support'
  | 'other'

export const BUSINESS_GROUP_ORDER: readonly BusinessGroupId[] = [
  'social',
  'finance',
  'accounting',
  'crm',
  'files',
  'productivity',
  'commerce',
  'support',
  'other',
]

const GROUP_LABELS: Record<BusinessGroupId, BusinessGroupId> = {
  social: 'social',
  finance: 'finance',
  accounting: 'accounting',
  crm: 'crm',
  files: 'files',
  productivity: 'productivity',
  commerce: 'commerce',
  support: 'support',
  other: 'other',
}

const CATEGORY_GROUP: Record<string, BusinessGroupId> = {
  // Social & marketing
  social: 'social',
  'social-media': 'social',
  'social-media-accounts': 'social',
  'social-media-management': 'social',
  'social-media-marketing': 'social',
  'social-&-creator-data': 'social',
  'marketing-&-social-media': 'social',
  'marketing-automation': 'social',
  marketing: 'social',
  'digital-marketing': 'social',
  'influencer-marketing': 'social',
  'affiliate-marketing': 'social',
  'ads-&-conversion': 'social',
  advertising: 'social',
  'advertising-&-marketing': 'social',
  'email-marketing': 'social',
  'sms-marketing': 'social',
  'video-&-audio': 'social',
  'video-marketing': 'social',
  'content-creation': 'social',
  'content-management': 'social',
  'seo-&-ai-visibility': 'social',
  'seo-&-analytics': 'social',
  seo: 'social',
  'web-scraping': 'social',
  'web-scraping-&-browser': 'social',
  'ai-web-scraping': 'social',
  'web-search-&-research': 'social',
  'web-research': 'social',
  'competitive-intelligence': 'social',
  'market-intelligence': 'social',
  analytics: 'social',
  'analytics-&-data': 'social',
  'web-analytics': 'social',
  // Finance & payments
  finance: 'finance',
  'finance-management': 'finance',
  'financial-management': 'finance',
  'financial-services': 'finance',
  'financial-software': 'finance',
  'financial-data': 'finance',
  fintech: 'finance',
  payment: 'finance',
  payments: 'finance',
  'payment-processing': 'finance',
  'payment-gateway': 'finance',
  'billing-services': 'finance',
  subscriptions: 'finance',
  'subscription-management': 'finance',
  payroll: 'finance',
  'expense-management': 'finance',
  'expense-tracking': 'finance',
  fundraising: 'finance',
  'market-data': 'finance',
  // Accounting & tax
  accounting: 'accounting',
  'accounting-software': 'accounting',
  'finance-&-accounting': 'accounting',
  'accounts-receivable-automation': 'accounting',
  invoicing: 'accounting',
  'invoice-management': 'accounting',
  'proposal-&-invoice-management': 'accounting',
  taxes: 'accounting',
  'tax-compliance': 'accounting',
  'sales-tax': 'accounting',
  // Sales & CRM
  crm: 'crm',
  'crm-(customer-relationship-management)': 'crm',
  'crm-integration': 'crm',
  'customer-relationship-management': 'crm',
  'customer-relationship-management-(crm)': 'crm',
  sales: 'crm',
  'sales-&-crm': 'crm',
  'sales-&-customer-support': 'crm',
  'sales-automation': 'crm',
  'sales-enablement': 'crm',
  'sales-engagement': 'crm',
  'sales-funnel': 'crm',
  'sales-intelligence': 'crm',
  'sales-management': 'crm',
  'sales-prospecting': 'crm',
  'b2b-sales': 'crm',
  'b2b-sales-intelligence': 'crm',
  'b2b-prospecting': 'crm',
  'b2b-contact-enrichment': 'crm',
  'b2b-email-finder': 'crm',
  'lead-generation': 'crm',
  'lead-generation-software': 'crm',
  'lead-management': 'crm',
  'lead-tracking': 'crm',
  prospecting: 'crm',
  'people-&-contact-data': 'crm',
  'contact-management': 'crm',
  // Files & storage
  'file-management-&-storage': 'files',
  'file-storage': 'files',
  'cloud-storage': 'files',
  'file-transfer': 'files',
  'file-conversion': 'files',
  'file-processing': 'files',
  'content-&-files': 'files',
  documents: 'files',
  'documents-&-ocr': 'files',
  'document-&-file-management': 'files',
  'document-management': 'files',
  'document-generation': 'files',
  'document-automation': 'files',
  'digital-signature': 'files',
  'electronic-signature': 'files',
  esignature: 'files',
  signatures: 'files',
  pdf: 'files',
  'pdf-generation': 'files',
  // Productivity, comms & collaboration
  productivity: 'productivity',
  'productivity-&-project-management': 'productivity',
  'productivity-&-collaboration': 'productivity',
  'productivity-tools': 'productivity',
  'business-productivity': 'productivity',
  calendar: 'productivity',
  scheduling: 'productivity',
  'scheduling-&-booking': 'productivity',
  'appointment-scheduling': 'productivity',
  booking: 'productivity',
  'task-management': 'productivity',
  'project-management': 'productivity',
  'work-management': 'productivity',
  'workflow-automation': 'productivity',
  'workflow-management': 'productivity',
  automation: 'productivity',
  'business-automation': 'productivity',
  'team-collaboration': 'productivity',
  'team-chat': 'productivity',
  collaboration: 'productivity',
  'collaboration-&-communication': 'productivity',
  communication: 'productivity',
  communications: 'productivity',
  'communication-&-messaging': 'productivity',
  'communication-tools': 'productivity',
  'business-messaging': 'productivity',
  messaging: 'productivity',
  chat: 'productivity',
  email: 'productivity',
  'email-services': 'productivity',
  'email-automation': 'productivity',
  'transactional-email': 'productivity',
  'video-conferencing': 'productivity',
  'online-meetings': 'productivity',
  'meeting-tools': 'productivity',
  'ai-meeting-assistants': 'productivity',
  notes: 'productivity',
  'note-taking': 'productivity',
  'knowledge-base': 'productivity',
  'knowledge-management': 'productivity',
  spreadsheet: 'productivity',
  spreadsheets: 'productivity',
  forms: 'productivity',
  'form-builder': 'productivity',
  'forms-&-surveys': 'productivity',
  surveys: 'productivity',
  survey: 'productivity',
  'hr-&-recruiting': 'productivity',
  'human-resources': 'productivity',
  recruiting: 'productivity',
  'time-tracking': 'productivity',
  'design-&-creative-tools': 'productivity',
  'design-tools': 'productivity',
  design: 'productivity',
  // Commerce
  commerce: 'commerce',
  ecommerce: 'commerce',
  'e-commerce': 'commerce',
  'e-commerce-integration': 'commerce',
  'e-commerce-tools': 'commerce',
  shopping: 'commerce',
  retail: 'commerce',
  'order-management': 'commerce',
  'inventory-management': 'commerce',
  shipping: 'commerce',
  'point-of-sale': 'commerce',
  'digital-marketplace': 'commerce',
  'digital-products': 'commerce',
  // Customer support
  'customer-support': 'support',
  'customer-support-automation': 'support',
  'customer-service': 'support',
  'customer-service-software': 'support',
  'customer-success': 'support',
  'customer-feedback': 'support',
  'customer-chat-software': 'support',
  support: 'support',
  'support-&-helpdesk-software': 'support',
  'help-desk': 'support',
  helpdesk: 'support',
  ticketing: 'support',
  'ticketing-system': 'support',
  'live-chat': 'support',
  'call-center-software': 'support',
  'contact-center-software': 'support',
  'it-service-management': 'support',
}

/** Presentation-only collision identity. It never decides whether an app is catalogued. */
export const NATIVE_SERVICE_KEYS: Readonly<Record<string, string>> = {
  asana: 'asana',
  cloudflare: 'cloudflare',
  discord: 'discord',
  github: 'github',
  gmail: 'gmail',
  googledrive: 'google-drive',
  googlecalendar: 'google-calendar',
  jira: 'jira',
  lark: 'lark',
  linear: 'linear',
  notion: 'notion',
  notion_mcp: 'notion',
  resend: 'resend',
  sentry: 'sentry',
  slack: 'slack',
  slackbot: 'slack',
  trello: 'trello',
}

const LEGACY_NATIVE_PERSONAL = new Set(['github', 'gmail', 'googledrive', 'googlecalendar'])
const LEGACY_PROVIDERS = new Set(['github', 'gmail', 'google-drive', 'google-calendar'])

type RawToolkit = {
  slug: string
  name: string
  type?: string
  auth_schemes?: string[]
  composio_managed_auth_schemes?: string[]
  no_auth?: boolean
  is_local_toolkit?: boolean
  deprecated?: unknown
  meta?: {
    description?: string
    app_url?: string
    logo?: string
    categories?: { id?: string; name?: string }[]
    tools_count?: number
    triggers_count?: number
    version?: string
  }
}

type RawTool = {
  slug: string
  name: string
  description?: string
  version?: string
  toolkit?: { slug?: string; name?: string }
  input_parameters?: Record<string, unknown> | null
  tags?: string[]
  is_deprecated?: boolean
}

type ToolkitSnapshot = {
  items: RawToolkit[]
  fetchedAt: number
  revision: string
  authConfigs: ComposioAuthConfigRecord[]
}

type ToolSnapshot = {
  items: RawTool[]
  fetchedAt: number
  revision: string
}

const CATALOG_TTL_MS = 10 * 60_000
const TOOLS_TTL_MS = 10 * 60_000
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/gu // eslint-disable-line no-control-regex
let toolkitCache: ToolkitSnapshot | null = null
let toolkitLoading: Promise<ToolkitSnapshot> | null = null
const toolsCache = new Map<string, ToolSnapshot>()
const toolsLoading = new Map<string, Promise<ToolSnapshot>>()

export function businessConnectorsEnabled(): boolean {
  return Boolean(config.byos.composio.apiKey) && config.byos.composio.businessConnectorsEnabled
}

export function safeComposioToolkitName(value: unknown): string | null {
  return sanitize(value, 80) || null
}

/** A safe catalog name already in process memory; this never performs a provider request. */
export function cachedComposioToolkitName(toolkit: string): string | null {
  const record = toolkitCache?.items.find((item) => item.slug === toolkit)

  return record ? safeComposioToolkitName(record.name) : null
}

async function paginated<T>(
  path: string,
  params: Record<string, string>,
): Promise<{ items: T[]; revision: string }> {
  const items: T[] = []
  let cursor: string | undefined

  for (let page = 0; page < 20; page++) {
    const search = new URLSearchParams({ limit: '1000', ...params })

    if (cursor) search.set('cursor', cursor)
    const response = await composioRequest<{
      items?: T[]
      next_cursor?: string | null
    }>('GET', `${path}?${search.toString()}`)

    items.push(...(response.items ?? []))
    if (!response.next_cursor) break
    cursor = response.next_cursor
  }

  return { items, revision: digestValue(items) }
}

async function loadAuthConfigs(): Promise<ComposioAuthConfigRecord[]> {
  return paginated<ComposioAuthConfigRecord>('/auth_configs', { limit: '200' }).then(({ items }) =>
    items.filter(
      (item) =>
        item.status === 'ENABLED' &&
        typeof item.toolkit?.slug === 'string' &&
        typeof item.auth_scheme === 'string',
    ),
  )
}

async function loadToolkitSnapshot(): Promise<ToolkitSnapshot> {
  if (toolkitCache && Date.now() - toolkitCache.fetchedAt < CATALOG_TTL_MS) return toolkitCache
  if (toolkitLoading) return toolkitLoading

  toolkitLoading = (async () => {
    try {
      const [toolkits, authConfigs] = await Promise.all([
        paginated<RawToolkit>('/toolkits', {
          sort_by: 'alphabetically',
          include_deprecated: 'false',
        }),
        loadAuthConfigs(),
      ])
      const items = toolkits.items.filter(
        (item) =>
          typeof item.slug === 'string' &&
          isToolkitSlug(item.slug) &&
          typeof item.name === 'string' &&
          item.is_local_toolkit !== true,
      )
      const revision = digestValue({
        toolkitRevision: toolkits.revision,
        authConfigRevision: digestValue(authConfigs),
      })

      toolkitCache = { items, authConfigs, fetchedAt: Date.now(), revision }

      return toolkitCache
    } catch (error) {
      if (toolkitCache) return toolkitCache
      throw error
    } finally {
      toolkitLoading = null
    }
  })()

  return toolkitLoading
}

function sanitize(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''

  return value.replace(CONTROL_CHARACTERS, ' ').replace(/\s+/gu, ' ').trim().slice(0, max)
}

function displayDescription(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const clean = value.replace(CONTROL_CHARACTERS, ' ').replace(/\s+/gu, ' ').trim()

  if (clean.length <= max) return clean
  const candidate = clean.slice(0, max - 1)
  const boundary = candidate.lastIndexOf(' ')
  const kept = boundary >= Math.floor(max * 0.6) ? candidate.slice(0, boundary) : candidate

  return `${kept.trimEnd()}…`
}

function toolkitMetadataKey(toolkit: RawToolkit): string {
  return digestValue({
    name: toolkit.name.trim(),
    appUrl: (toolkit.meta?.app_url ?? '').trim(),
    description: (toolkit.meta?.description ?? '').trim(),
    categories: (toolkit.meta?.categories ?? [])
      .map((category) => ({ id: category.id ?? '', name: category.name ?? '' }))
      .toSorted((a, b) => a.id.localeCompare(b.id) || a.name.localeCompare(b.name)),
    authSchemes: (toolkit.auth_schemes ?? []).toSorted((a, b) => a.localeCompare(b)),
    managedAuthSchemes: (toolkit.composio_managed_auth_schemes ?? []).toSorted((a, b) =>
      a.localeCompare(b),
    ),
    toolsCount: toolkit.meta?.tools_count ?? null,
  })
}

/** Discovery hides only an unowned placeholder duplicate with an equivalent concrete snapshot. */
function toolkitDiscoveryItems(
  items: readonly RawToolkit[],
  docs: readonly { provider: string; teamId?: string }[],
  teamId: string,
): RawToolkit[] {
  const validMetadata = new Set(
    items
      .filter((toolkit) => {
        const version = toolkit.meta?.version

        return version !== undefined && /^\d{8}_\d{2}$/u.test(version) && version !== '00000000_00'
      })
      .map(toolkitMetadataKey),
  )
  const owned = new Set(docs.filter((doc) => doc.teamId === teamId).map((doc) => doc.provider))

  return items.filter((toolkit) => {
    if (toolkit.meta?.version !== '00000000_00') return true
    if (!validMetadata.has(toolkitMetadataKey(toolkit))) return true

    return owned.has(personalProviderForToolkit(toolkit.slug))
  })
}

function categoriesOf(toolkit: RawToolkit): { id: string; name: string }[] {
  return (toolkit.meta?.categories ?? []).flatMap((category) => {
    const id = sanitize(category.id, 100)

    if (!id) return []

    return [{ id, name: sanitize(category.name, 100) || id }]
  })
}

export function businessGroupForCategories(categories: readonly { id: string }[]): BusinessGroupId {
  for (const group of BUSINESS_GROUP_ORDER) {
    if (group === 'other') return 'other'
    if (categories.some((category) => CATEGORY_GROUP[category.id] === group)) return group
  }

  return 'other'
}

function exactConfigs(
  toolkit: string,
  configs: readonly ComposioAuthConfigRecord[],
  mode: ComposioGenericAuthMode,
): ComposioAuthConfigRecord[] {
  return configs.filter((config) => {
    if (config.toolkit?.slug !== toolkit || config.status !== 'ENABLED') return false
    if (mode === 'managed_oauth')
      return (
        config.is_composio_managed === true &&
        (config.auth_scheme === 'OAUTH1' || config.auth_scheme === 'OAUTH2')
      )
    if (mode === 'hosted_api_key')
      return config.is_composio_managed === false && config.auth_scheme === 'API_KEY'

    return config.is_composio_managed === false && config.auth_scheme === 'DCR_OAUTH'
  })
}

function authOffer(
  toolkit: RawToolkit,
  configs: readonly ComposioAuthConfigRecord[],
): {
  status: 'available' | 'setup_required' | 'unavailable'
  mode: ComposioGenericAuthMode | null
  conditional: boolean
  reason:
    | 'auth_config_ambiguous'
    | 'auth_config_missing'
    | 'auth_mode_unsupported'
    | 'dcr_not_smoke_tested'
    | null
} {
  const managed = (toolkit.composio_managed_auth_schemes ?? []).filter(
    (scheme) => scheme === 'OAUTH1' || scheme === 'OAUTH2',
  )

  if (managed.length > 0) {
    const matching = exactConfigs(toolkit.slug, configs, 'managed_oauth')

    if (matching.length > 1)
      return {
        status: 'setup_required',
        mode: 'managed_oauth',
        conditional: false,
        reason: 'auth_config_ambiguous',
      }

    return { status: 'available', mode: 'managed_oauth', conditional: false, reason: null }
  }
  if ((toolkit.auth_schemes ?? []).includes('API_KEY')) {
    const matching = exactConfigs(toolkit.slug, configs, 'hosted_api_key')

    if (matching.length > 1)
      return {
        status: 'setup_required',
        mode: 'hosted_api_key',
        conditional: false,
        reason: 'auth_config_ambiguous',
      }

    return { status: 'available', mode: 'hosted_api_key', conditional: false, reason: null }
  }
  if ((toolkit.auth_schemes ?? []).includes('DCR_OAUTH')) {
    const matching = exactConfigs(toolkit.slug, configs, 'dcr_oauth')

    if (matching.length > 1)
      return {
        status: 'setup_required',
        mode: 'dcr_oauth',
        conditional: false,
        reason: 'auth_config_ambiguous',
      }
    if (matching.length === 0)
      return {
        status: 'setup_required',
        mode: 'dcr_oauth',
        conditional: false,
        reason: 'auth_config_missing',
      }
    if (!config.byos.composio.dcrVerifiedToolkits.includes(toolkit.slug))
      return {
        status: 'setup_required',
        mode: 'dcr_oauth',
        conditional: false,
        reason: 'dcr_not_smoke_tested',
      }

    return {
      status: 'available',
      mode: 'dcr_oauth',
      conditional: true,
      reason: null,
    }
  }

  return {
    status: 'unavailable',
    mode: null,
    conditional: false,
    reason: 'auth_mode_unsupported',
  }
}

function connectedFor(
  docs: readonly {
    _id: { toHexString(): string }
    provider: string
    login: string | null
    teamId?: string
  }[],
  provider: PersonalCredentialProvider,
  teamId: string,
) {
  return docs
    .filter((doc) => doc.provider === provider && doc.teamId === teamId)
    .map((doc) => ({
      id: doc._id.toHexString(),
      label: sanitize(doc.login, 80) || 'Connected account',
      status: 'unknown' as const,
    }))
}

function entryFor(
  toolkit: RawToolkit,
  configs: readonly ComposioAuthConfigRecord[],
  docs: readonly {
    _id: { toHexString(): string }
    provider: string
    login: string | null
    teamId?: string
  }[],
  teamId: string,
  index: number,
) {
  const categories = categoriesOf(toolkit)
  const group = businessGroupForCategories(categories)
  const providerId = personalProviderForToolkit(toolkit.slug)
  const connectedAccounts = connectedFor(docs, providerId, teamId)
  const offer = authOffer(toolkit, configs)
  const connected = connectedAccounts.length > 0
  const canAddAnother =
    offer.status === 'available' &&
    !(toolkit.slug in GOOGLE_TOOLKIT_TO_PROVIDER) &&
    !LEGACY_PROVIDERS.has(providerId)
  const status = connected ? 'connected' : offer.status
  const action =
    connected && canAddAnother
      ? 'add_another'
      : connected
        ? 'manage'
        : offer.status === 'available'
          ? 'connect'
          : offer.status === 'setup_required' || offer.status === 'unavailable'
            ? 'details'
            : 'none'
  const statusDetail =
    offer.reason === 'auth_config_ambiguous'
      ? "This app has more than one connection setup, so it can't be connected yet."
      : offer.reason === 'auth_config_missing'
        ? 'This app needs setup before you can connect it.'
        : offer.reason === 'dcr_not_smoke_tested'
          ? "Connecting this app hasn't been verified yet."
          : offer.reason === 'auth_mode_unsupported'
            ? "Cerin can't connect to this app yet."
            : null
  const nativeServiceKey = NATIVE_SERVICE_KEYS[toolkit.slug] ?? null
  const logoUrl = safeComposioLogoUrl(toolkit.meta?.logo)
    ? `/connector-logos/${encodeURIComponent(toolkit.slug)}`
    : null

  return {
    providerId,
    toolkit: toolkit.slug,
    source: 'composio' as const,
    ownership: 'personal' as const,
    displayName: sanitize(toolkit.name, 80) || toolkit.slug,
    description: displayDescription(toolkit.meta?.description, 200),
    group,
    groupLabelKey: GROUP_LABELS[group],
    categories,
    status,
    statusReasonCode: offer.reason,
    statusDetail,
    connect: {
      mode: offer.mode,
      action,
      conditional: offer.conditional,
      canAddAnother,
      setupUrl: null,
    },
    connectedAccounts,
    capability: {
      tools: typeof toolkit.meta?.tools_count === 'number' ? toolkit.meta.tools_count : 0,
      read: null,
      approvalRequired: null,
      serverDenied: null,
      summary: 'unknown' as const,
    },
    collision: {
      nativeServiceKey,
      nativePersonalProvider: LEGACY_NATIVE_PERSONAL.has(toolkit.slug),
    },
    keywords: sanitize(
      [
        toolkit.name,
        toolkit.meta?.description,
        ...categories.map((category) => category.name),
      ].join(' '),
      300,
    ),
    rank: index,
    iconKey: nativeServiceKey,
    logoUrl,
  }
}

function encodeCursor(value: {
  offset: number
  scope: 'business' | 'all'
  q: string
  group: BusinessGroupId | null
  revision: string
}): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

function decodeCursor(cursor: string): {
  offset: number
  scope: 'business' | 'all'
  q: string
  group: BusinessGroupId | null
  revision: string
} {
  try {
    const raw = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >

    if (
      typeof raw.offset !== 'number' ||
      !Number.isInteger(raw.offset) ||
      raw.offset < 0 ||
      raw.offset > 10_000 ||
      (raw.scope !== 'business' && raw.scope !== 'all') ||
      typeof raw.q !== 'string' ||
      (raw.group !== null && !BUSINESS_GROUP_ORDER.includes(raw.group as BusinessGroupId)) ||
      typeof raw.revision !== 'string'
    )
      throw new Error('bad cursor')

    return raw as {
      offset: number
      scope: 'business' | 'all'
      q: string
      group: BusinessGroupId | null
      revision: string
    }
  } catch {
    throw new AppError(400, 'invalid_cursor', 'The catalog cursor is invalid or expired')
  }
}

export async function getBusinessConnectorCatalog(args: {
  userId: string
  teamId: string
  q?: string
  scope?: 'business' | 'all'
  group?: BusinessGroupId
  limit?: number
  cursor?: string
}) {
  if (!businessConnectorsEnabled()) {
    return {
      enabled: false,
      scope: args.scope === 'all' ? ('all' as const) : ('business' as const),
      entries: [],
      groups: [],
      nextCursor: null,
      stale: false,
      revision: 'disabled',
    }
  }

  const snapshot = await loadToolkitSnapshot()
  const q = sanitize(args.q, 80).toLowerCase()
  const requestedScope = args.scope ?? (q ? 'all' : 'business')
  const group = args.group ?? null
  const decoded = args.cursor ? decodeCursor(args.cursor) : null

  if (
    decoded &&
    (decoded.q !== q ||
      decoded.scope !== requestedScope ||
      decoded.group !== group ||
      decoded.revision !== snapshot.revision)
  )
    throw new AppError(
      409,
      'catalog_revision_changed',
      'The connector list has changed. Refresh it to continue',
    )
  const offset = decoded?.offset ?? 0
  const limit = Math.min(50, Math.max(1, args.limit ?? 24))
  const docs = await personalCredentials()
    .find({ userId: args.userId }, { projection: { provider: 1, login: 1, teamId: 1 } })
    .toArray()
  const discoveryItems = toolkitDiscoveryItems(snapshot.items, docs, args.teamId)
  const allEntries = discoveryItems
    .map((toolkit, index) => entryFor(toolkit, snapshot.authConfigs, docs, args.teamId, index))
    .filter((entry) => requestedScope === 'all' || entry.group !== 'other')
    .filter((entry) => !group || entry.group === group)
    .filter((entry) => {
      if (!q) return true

      return `${entry.displayName} ${entry.toolkit} ${entry.description} ${entry.group} ${entry.keywords}`
        .toLowerCase()
        .includes(q)
    })
  const counts = new Map<BusinessGroupId, number>()

  for (const toolkit of discoveryItems) {
    const categories = categoriesOf(toolkit)
    const categoryGroup = businessGroupForCategories(categories)

    if (requestedScope === 'business' && categoryGroup === 'other') continue
    if (group && categoryGroup !== group) continue
    if (q) {
      const haystack = [
        toolkit.slug,
        toolkit.name,
        toolkit.meta?.description ?? '',
        ...categories.map((category) => category.name),
      ]
        .join(' ')
        .toLowerCase()

      if (!haystack.includes(q)) continue
    }
    counts.set(categoryGroup, (counts.get(categoryGroup) ?? 0) + 1)
  }

  return {
    enabled: true,
    scope: requestedScope,
    entries: allEntries.slice(offset, offset + limit),
    groups: BUSINESS_GROUP_ORDER.flatMap((id) => {
      const count = counts.get(id) ?? 0

      return count ? [{ id, labelKey: id, count }] : []
    }),
    nextCursor:
      offset + limit < allEntries.length
        ? encodeCursor({
            offset: offset + limit,
            scope: requestedScope,
            q,
            group,
            revision: snapshot.revision,
          })
        : null,
    stale: Date.now() - snapshot.fetchedAt >= CATALOG_TTL_MS,
    revision: snapshot.revision,
  }
}

async function loadToolSnapshot(toolkit: string): Promise<ToolSnapshot> {
  const cached = toolsCache.get(toolkit)

  if (cached && Date.now() - cached.fetchedAt < TOOLS_TTL_MS) return cached
  const loading = toolsLoading.get(toolkit)

  if (loading) return loading

  const promise = paginated<RawTool>('/tools', {
    toolkit_slug: toolkit,
    toolkit_versions: 'latest',
    include_deprecated: 'false',
  })
    .then(({ items, revision }) => {
      const snapshot = {
        items: items.filter(
          (item) => item.is_deprecated !== true && item.toolkit?.slug === toolkit,
        ),
        fetchedAt: Date.now(),
        revision,
      }

      toolsCache.set(toolkit, snapshot)

      return snapshot
    })
    .finally(() => toolsLoading.delete(toolkit))

  toolsLoading.set(toolkit, promise)

  return promise
}

function legacyDecision(tool: RawTool): ComposioToolPolicyDecision | null {
  const toolkit = tool.toolkit?.slug

  if (toolkit !== 'gmail' && toolkit !== 'googledrive' && toolkit !== 'googlecalendar') return null

  return composioToolProvider(tool.slug)
    ? {
        riskClass: 'read',
        availability: 'allowed',
        denyReasonCode: null,
        policyVersion: 'legacy-google',
      }
    : {
        riskClass: 'unknown',
        availability: 'server_denied',
        denyReasonCode: 'unknown_policy',
        policyVersion: 'legacy-google',
      }
}

export async function getComposioToolkit(providerId: string, userId: string, teamId: string) {
  const toolkit = toolkitForPersonalProvider(providerId)

  if (!toolkit) throw new AppError(404, 'connector_not_found', 'Connector not found')
  if (providerId.startsWith('composio:') && toolkit in GOOGLE_TOOLKIT_TO_PROVIDER)
    throw new AppError(
      400,
      'duplicate_generic_provider',
      'Use the existing Google connection instead',
    )
  const snapshot = await loadToolkitSnapshot()
  const record = snapshot.items.find((item) => item.slug === toolkit)

  if (!record) throw new AppError(404, 'connector_not_found', 'Connector not found')
  const docs = await personalCredentials()
    .find({ userId }, { projection: { provider: 1, login: 1, teamId: 1 } })
    .toArray()

  return entryFor(record, snapshot.authConfigs, docs, teamId, 0)
}

export async function getComposioToolPage(args: {
  providerId: string
  q?: string
  limit?: number
  cursor?: string
}) {
  if (!businessConnectorsEnabled())
    throw new AppError(404, 'connector_not_found', 'Connector not found')
  const toolkit = toolkitForPersonalProvider(args.providerId)

  if (!toolkit) throw new AppError(404, 'connector_not_found', 'Connector not found')
  if (args.providerId.startsWith('composio:') && toolkit in GOOGLE_TOOLKIT_TO_PROVIDER)
    throw new AppError(
      400,
      'duplicate_generic_provider',
      'Use the existing Google connection instead',
    )
  const snapshot = await loadToolSnapshot(toolkit)
  const q = sanitize(args.q, 80).toLowerCase()
  const offset = args.cursor
    ? decodeToolCursor(args.cursor, { q, toolkit, revision: snapshot.revision })
    : 0
  const limit = Math.min(100, Math.max(1, args.limit ?? 30))
  const entries = snapshot.items
    .map((tool) => toolDescription(tool))
    .filter(
      (tool) => !q || `${tool.name} ${tool.description} ${tool.slug}`.toLowerCase().includes(q),
    )

  return {
    providerId: args.providerId,
    toolkit,
    entries: entries.slice(offset, offset + limit),
    counts: {
      tools: entries.length,
      read: entries.filter((entry) => entry.availability === 'allowed').length,
      approvalRequired: entries.filter((entry) => entry.availability === 'approval_required')
        .length,
      serverDenied: entries.filter((entry) => entry.availability === 'server_denied').length,
    },
    nextCursor:
      offset + limit < entries.length
        ? encodeToolCursor({
            offset: offset + limit,
            q,
            toolkit,
            revision: snapshot.revision,
          })
        : null,
    stale: Date.now() - snapshot.fetchedAt >= TOOLS_TTL_MS,
  }
}

function encodeToolCursor(value: {
  offset: number
  q: string
  toolkit: string
  revision: string
}): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

function decodeToolCursor(
  cursor: string,
  expected: { q: string; toolkit: string; revision: string },
): number {
  let raw: Record<string, unknown>

  try {
    raw = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as Record<string, unknown>
  } catch {
    throw new AppError(400, 'invalid_cursor', 'The tool cursor is invalid or expired')
  }

  if (
    raw.q !== expected.q ||
    raw.toolkit !== expected.toolkit ||
    typeof raw.offset !== 'number' ||
    !Number.isInteger(raw.offset) ||
    raw.offset < 0 ||
    raw.offset > 5000
  )
    throw new AppError(400, 'invalid_cursor', 'The tool cursor is invalid or expired')
  if (raw.revision !== expected.revision)
    throw new AppError(
      409,
      'tool_metadata_changed',
      "This tool's details have changed. Refresh and try again",
    )

  return raw.offset
}

function toolDescription(tool: RawTool) {
  const version = typeof tool.version === 'string' ? tool.version.trim() : ''
  const versionValid = /^\d{8}_\d{2}$/u.test(version)
  const inputParameters =
    tool.input_parameters !== null &&
    typeof tool.input_parameters === 'object' &&
    !Array.isArray(tool.input_parameters)
      ? tool.input_parameters
      : undefined
  const decision =
    legacyDecision(tool) ??
    classifyComposioTool({
      slug: tool.slug,
      name: tool.name,
      description: tool.description,
      tags: tool.tags ?? [],
      toolkit: tool.toolkit?.slug,
      inputParameters,
      snapshotValid: versionValid && Boolean(inputParameters),
    })

  return {
    slug: tool.slug,
    name: sanitize(tool.name, 100) || tool.slug,
    description: sanitize(tool.description, 300),
    riskClass: decision.riskClass,
    availability: decision.availability,
    denyReasonCode: decision.denyReasonCode,
    toolkitVersion: versionValid ? version : '',
    schemaDigest: inputParameters ? digestValue(inputParameters) : '',
    policyVersion: decision.policyVersion,
  }
}

export async function getExactComposioTool(toolSlug: string): Promise<{
  tool: RawTool
  toolkit: string
  description: ReturnType<typeof toolDescription>
}> {
  const response = await composioRequest<RawTool>(
    'GET',
    `/tools/${encodeURIComponent(toolSlug)}?toolkit_versions=latest`,
  )

  if (
    response.slug !== toolSlug ||
    response.is_deprecated === true ||
    typeof response.toolkit?.slug !== 'string' ||
    !/^\d{8}_\d{2}$/u.test(response.version?.trim() ?? '') ||
    response.input_parameters === null ||
    typeof response.input_parameters !== 'object' ||
    Array.isArray(response.input_parameters)
  )
    throw new AppError(
      409,
      'tool_metadata_changed',
      "This tool's details have changed. Refresh and try again",
    )

  return {
    tool: response,
    toolkit: response.toolkit.slug,
    description: toolDescription(response),
  }
}

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^127\./,
  /^10\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
  /^\[?(::1|fc|fd|fe80)/i,
]

export function safeComposioLogoUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()

  if (!trimmed || trimmed.length > 512) return null
  try {
    const parsed = new URL(trimmed)

    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
      return null
    }
    const host = parsed.hostname.toLowerCase()

    if (!host || !host.includes('.') || PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) {
      return null
    }

    return parsed.href
  } catch {
    return null
  }
}

export async function getComposioToolkitLogoUrl(toolkit: string): Promise<string | null> {
  if (!businessConnectorsEnabled() || !isToolkitSlug(toolkit)) return null
  const snapshot = await loadToolkitSnapshot()
  const record = snapshot.items.find((item) => item.slug === toolkit)

  return safeComposioLogoUrl(record?.meta?.logo)
}

export async function getGenericAuthConfigs(toolkit: string) {
  return listComposioAuthConfigs(toolkit)
}

export function resetComposioCatalogCacheForTests(): void {
  toolkitCache = null
  toolkitLoading = null
  toolsCache.clear()
  toolsLoading.clear()
}
