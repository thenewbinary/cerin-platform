import { randomUUID } from 'node:crypto'

import type { BrokerAuthorizationBinding } from '@/lib/claude-code-preview/decision-waiter'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ComposioToolRiskClass } from '@/lib/composio-tool-policy'

import {
  awaitPreviewDecision,
  registerPreviewWait,
} from '@/lib/claude-code-preview/decision-waiter'
import { OPENAB_PERMISSION_DECISION_TIMEOUT_MS } from '@/lib/claude-code-preview/openab-permission-bridge'
import { previewRunStreamId, publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'

export type BrokerApprovalResult =
  | { status: 'approved'; waitId: string }
  | { status: 'denied'; waitId: string }
  | { status: 'expired'; waitId: string }
  | { status: 'unavailable' }

function displayLabel(value: string, fallback: string): string {
  const clean = value
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 80)

  return clean || fallback
}

type BrokerApprovalDeps = {
  activeRun: (ctx: PreviewToolContext) => Promise<string | undefined>
  publish: typeof publishPreviewFrame
  register: typeof registerPreviewWait
  await: typeof awaitPreviewDecision
  timeoutMs: number
}

const defaultDeps: BrokerApprovalDeps = {
  activeRun: previewRunStreamId,
  publish: publishPreviewFrame,
  register: registerPreviewWait,
  await: awaitPreviewDecision,
  timeoutMs: OPENAB_PERMISSION_DECISION_TIMEOUT_MS,
}

export async function requestBrokerApproval(
  ctx: PreviewToolContext,
  args: {
    binding: BrokerAuthorizationBinding
    displayName: string
    appName: string
    accountLabel: string | null
    riskClass: Extract<ComposioToolRiskClass, 'write' | 'publish'>
    details: unknown
  },
  deps: BrokerApprovalDeps = defaultDeps,
): Promise<BrokerApprovalResult> {
  const activeStreamId = await deps.activeRun(ctx).catch(() => {})

  if (!activeStreamId) return { status: 'unavailable' }

  const action = displayLabel(args.displayName, 'This action')
  const appName = displayLabel(args.appName, '')
  const accountLabel = displayLabel(args.accountLabel ?? '', '')
  const toolCallId = `cerin-composio-${randomUUID()}`
  const card = {
    type: 'tool-input-available',
    toolCallId,
    toolName: 'composio_execute',
    input: {
      title: appName ? ['Approve ', action, ' in ', appName, '?'].join('') : `Approve ${action}?`,
      action,
      ...(appName ? { appName } : {}),
      ...(accountLabel ? { accountLabel, accountDetail: `Account: ${accountLabel}` } : {}),
      riskClass: args.riskClass,
      details: args.details,
      actionDigest: args.binding.actionDigest,
      expiresAt: new Date(args.binding.expiresAt).toISOString(),
    },
  }

  await deps.publish(ctx, card)
  const wait = await deps.register({
    userId: ctx.userId,
    sessionId: ctx.sessionId,
    kind: 'authorization-rule',
    ref: args.binding.actionDigest,
    waitId: toolCallId,
    brokerBinding: args.binding,
  })

  await deps.publish(ctx, {
    type: 'tool-approval-request',
    toolCallId,
    approvalId: toolCallId,
  })
  const decision = await deps.await({
    userId: ctx.userId,
    sessionId: ctx.sessionId,
    waitId: wait.waitId,
    timeoutMs: deps.timeoutMs,
  })

  if (decision.timedOut) {
    await deps.publish(ctx, {
      type: 'tool-output-error',
      toolCallId,
      errorText: decision.reason === 'timeout' ? 'Approval expired' : 'Approval unavailable',
    })

    return { status: 'expired', waitId: wait.waitId }
  }
  if (decision.decision.payload.decision !== 'approved') {
    await deps.publish(ctx, {
      type: 'tool-output-error',
      toolCallId,
      errorText: 'Approval denied',
    })

    return { status: 'denied', waitId: wait.waitId }
  }
  await deps.publish(ctx, {
    type: 'tool-output-available',
    toolCallId,
    output: { approved: true, actionDigest: args.binding.actionDigest },
  })

  return { status: 'approved', waitId: wait.waitId }
}
