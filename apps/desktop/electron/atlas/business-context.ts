import { call } from './client'

import type {
  BusinessContextInput,
  BusinessContextResponse,
  ExtractBusinessContextResult,
} from '../../src/types/business-context'

const path = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/business-context`

export function getBusinessContext(teamId: string): Promise<BusinessContextResponse> {
  return call<BusinessContextResponse>('GET', path(teamId))
}

export function saveBusinessContext(
  teamId: string,
  input: BusinessContextInput,
): Promise<BusinessContextResponse> {
  return call<BusinessContextResponse>('PUT', path(teamId), input, { retry: false })
}

export function extractBusinessContext(
  teamId: string,
  url: string,
  apply: boolean,
): Promise<ExtractBusinessContextResult> {
  return call<ExtractBusinessContextResult>(
    'POST',
    `${path(teamId)}/extract`,
    { url, apply },
    { retry: false, timeoutMs: 45_000 },
  )
}
