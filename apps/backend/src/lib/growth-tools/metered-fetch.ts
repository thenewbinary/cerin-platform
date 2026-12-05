import {
  beginExternalUsageAttempt,
  settleExternalUsageAttempt,
} from '@/lib/billing/external-usage'
import { AppError } from '@/lib/errors'

import {
  mapProxyErrorStatus,
  parseUpstreamJson,
  REQUEST_TIMEOUT_MS,
  upstreamErrorSummary,
} from './proxy'

import type { ExternalUsageDeps, ExternalUsageProvider } from '@/lib/billing/external-usage'

export type MeteredUpstreamJsonOptions = {
  teamId: string
  userId?: string
  provider: ExternalUsageProvider
  operation: string
  upstreamCostUsd: number
  errorCode: string
  timeoutMessage: string
  failPrefix: string
  url: string
  init: RequestInit
  fetchFn: typeof fetch
  usageDeps?: ExternalUsageDeps
  extractCallId?: (payload: unknown) => string | null
}

export async function meteredUpstreamJson(opts: MeteredUpstreamJsonOptions): Promise<unknown> {
  const attempt = await beginExternalUsageAttempt(
    {
      teamId: opts.teamId,
      userId: opts.userId,
      provider: opts.provider,
      operation: opts.operation,
      estimatedUpstreamCostUsd: opts.upstreamCostUsd,
    },
    opts.usageDeps,
  )
  let response: Response

  try {
    response = await opts.fetchFn(opts.url, {
      ...opts.init,
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch {
    await settleExternalUsageAttempt(
      {
        attemptId: attempt.attemptId,
        teamId: opts.teamId,
        succeeded: false,
        upstreamCostUsd: 0,
        startedAtMs: attempt.startedAtMs,
      },
      opts.usageDeps,
    )
    throw new AppError(502, opts.errorCode, opts.timeoutMessage)
  }

  const payload = await parseUpstreamJson(response)

  if (!response.ok) {
    await settleExternalUsageAttempt(
      {
        attemptId: attempt.attemptId,
        teamId: opts.teamId,
        succeeded: false,
        upstreamCostUsd: 0,
        httpStatus: response.status,
        startedAtMs: attempt.startedAtMs,
      },
      opts.usageDeps,
    )
    throw new AppError(
      mapProxyErrorStatus(response.status),
      opts.errorCode,
      `${opts.failPrefix} (HTTP ${String(response.status)})${upstreamErrorSummary(payload)}`,
    )
  }

  await settleExternalUsageAttempt(
    {
      attemptId: attempt.attemptId,
      teamId: opts.teamId,
      succeeded: true,
      upstreamCostUsd: opts.upstreamCostUsd,
      externalCallId: opts.extractCallId?.(payload) ?? null,
      httpStatus: response.status,
      startedAtMs: attempt.startedAtMs,
    },
    opts.usageDeps,
  )

  return payload
}
