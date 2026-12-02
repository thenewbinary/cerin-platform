// Mirrors the backend's business connector catalog (frontend-contract.ts). Display text arrives
// sanitized; ids, toolkit slugs and modes are never shown.

import type { PersonalCredentialProvider } from './personal-credentials.ts'

export const BUSINESS_GROUP_IDS = [
  'social',
  'finance',
  'accounting',
  'crm',
  'files',
  'productivity',
  'commerce',
  'support',
  'other',
] as const

export type BusinessGroupId = (typeof BUSINESS_GROUP_IDS)[number]

export type CatalogScope = 'business' | 'all'

export type ConnectorStatus = 'connected' | 'available' | 'setup_required' | 'unavailable'

export type ConnectorStatusReasonCode =
  | 'auth_config_ambiguous'
  | 'auth_config_missing'
  | 'auth_mode_unsupported'
  | 'dcr_not_smoke_tested'
  | 'catalog_stale'
  | 'source_unavailable'

export type ConnectorAction = 'connect' | 'add_another' | 'manage' | 'details' | 'none'

export type ConnectedAccountSummary = {
  /** Cerin connection id. */
  id: string
  label: string
  /** `unknown`: the server has not checked this account's health; not a warning. */
  status: 'active' | 'needs_attention' | 'unknown'
}

export type ConnectorCatalogItem = {
  providerId: PersonalCredentialProvider
  toolkit: string
  source: 'composio'
  ownership: 'personal'
  displayName: string
  description: string
  /** A newer server may send a group this client does not know; it files under Other. */
  group: BusinessGroupId
  groupLabelKey?: BusinessGroupId
  categories?: { id: string; name: string }[]
  /** An unknown status from a newer server offers information only. */
  status: ConnectorStatus
  statusReasonCode: ConnectorStatusReasonCode | null
  statusDetail: string | null
  connect: {
    mode: string | null
    action: ConnectorAction
    conditional: boolean
    canAddAnother: boolean
    setupUrl: string | null
  }
  connectedAccounts: ConnectedAccountSummary[]
  capability?: {
    tools: number
    read: number | null
    approvalRequired: number | null
    serverDenied: number | null
    summary: 'data_access' | 'writes_need_approval' | 'limited' | 'unavailable' | 'unknown'
  }
  collision?: { nativeServiceKey: string | null; nativePersonalProvider: boolean }
  keywords?: string
  rank: number
  iconKey: string | null
  logoUrl?: string | null
}

export type CatalogGroupFacet = { id: BusinessGroupId; labelKey?: string; count: number }

export type BusinessConnectorCatalogPage = {
  enabled: boolean
  scope: CatalogScope
  entries: ConnectorCatalogItem[]
  groups: CatalogGroupFacet[]
  nextCursor: string | null
  stale: boolean
  revision: string
}

export type BusinessConnectorCatalogQuery = {
  q?: string
  scope?: CatalogScope
  group?: BusinessGroupId
  limit?: number
  cursor?: string
}

export type ConnectorToolDescription = {
  slug: string
  name: string
  description: string
  riskClass: string
  availability: 'allowed' | 'approval_required' | 'server_denied'
}

export type ConnectorToolPage = {
  providerId: PersonalCredentialProvider
  toolkit: string
  entries: ConnectorToolDescription[]
  nextCursor: string | null
  stale: boolean
}
