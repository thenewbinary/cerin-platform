import { describe, expect, test } from 'bun:test'

import { requestBrokerApproval } from './composio-broker-approval'

import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx: PreviewToolContext = {
  userId: 'owner',
  conversationOwnerUserId: 'owner',
  teamId: 'team',
  sessionId: 'session',
  locale: 'en-US',
}
const binding = {
  userId: 'owner',
  conversationOwnerUserId: 'owner',
  sessionId: 'session',
  teamId: 'team',
  connectionId: 'connection',
  providerId: 'composio:quickbooks',
  toolkit: 'quickbooks',
  tool: 'QUICKBOOKS_CREATE_INVOICE',
  toolkitVersion: '20261120_00',
  schemaDigest: 'schema',
  policyVersion: '2026-11-29.3',
  riskClass: 'write',
  actionDigest: 'action',
  expiresAt: Date.now() + 60_000,
}

function harness(
  decision:
    | { timedOut: false; decision: { payload: Record<string, unknown>; resolvedAt: number } }
    | { timedOut: true; reason: 'timeout' | 'vanished' | 'aborted' },
  active = true,
) {
  const frames: Record<string, unknown>[] = []
  const waits: PreviewWait[] = []

  return {
    frames,
    waits,
    deps: {
      activeRun: () => Promise.resolve(active ? 'stream' : undefined),
      publish: (
        _ctx: Pick<PreviewToolContext, 'userId' | 'sessionId' | 'conversationOwnerUserId'>,
        frame: Record<string, unknown>,
      ) => {
        frames.push(frame)

        return Promise.resolve()
      },
      register: (
        args: Parameters<
          typeof import('@/lib/claude-code-preview/decision-waiter').registerPreviewWait
        >[0],
      ) => {
        const wait = { ...args, waitId: args.waitId ?? 'wait', createdAt: 1 }

        waits.push(wait)

        return Promise.resolve(wait)
      },
      await: () => Promise.resolve(decision),
      timeoutMs: 1_000,
    },
  }
}

describe('generic broker approval card', () => {
  test('uses the existing generic card and authorization-rule wait with exact binding', async () => {
    const testHarness = harness({
      timedOut: false,
      decision: { payload: { decision: 'approved' }, resolvedAt: 2 },
    })
    const result = await requestBrokerApproval(
      ctx,
      {
        binding,
        displayName: 'Create Invoice',
        appName: 'QuickBooks',
        accountLabel: 'Connected',
        riskClass: 'write',
        details: '{"amount":125}',
      },
      testHarness.deps,
    )

    expect(result).toMatchObject({ status: 'approved' })
    expect(testHarness.waits).toEqual([
      expect.objectContaining({
        userId: 'owner',
        sessionId: 'session',
        kind: 'authorization-rule',
        ref: 'action',
        brokerBinding: binding,
      }),
    ])
    expect(testHarness.frames.map((frame) => frame.type)).toEqual([
      'tool-input-available',
      'tool-approval-request',
      'tool-output-available',
    ])
    expect(testHarness.frames[0]).toMatchObject({
      toolName: 'composio_execute',
      input: {
        title: 'Approve Create Invoice in QuickBooks?',
        action: 'Create Invoice',
        appName: 'QuickBooks',
        accountLabel: 'Connected',
        accountDetail: 'Account: Connected',
        riskClass: 'write',
        actionDigest: 'action',
      },
    })
    expect(testHarness.frames[0]?.input).not.toHaveProperty('toolkit')
    expect(testHarness.frames[0]?.input).not.toHaveProperty('tool')
  })

  test('the app in the title disambiguates the same action in two apps', async () => {
    const titles: string[] = []

    for (const appName of ['QuickBooks', 'FreshBooks']) {
      const testHarness = harness({
        timedOut: false,
        decision: { payload: { decision: 'rejected' }, resolvedAt: 2 },
      })

      await requestBrokerApproval(
        ctx,
        {
          binding,
          displayName: 'Create Invoice',
          appName,
          accountLabel: 'Finance',
          riskClass: 'write',
          details: '{"amount":125}',
        },
        testHarness.deps,
      )
      titles.push((testHarness.frames[0]?.input as { title: string }).title)
    }

    expect(titles).toEqual([
      'Approve Create Invoice in QuickBooks?',
      'Approve Create Invoice in FreshBooks?',
    ])
  })

  test('an absent app or account label omits the app and account detail safely', async () => {
    const testHarness = harness({
      timedOut: false,
      decision: { payload: { decision: 'rejected' }, resolvedAt: 2 },
    })

    await requestBrokerApproval(
      ctx,
      {
        binding,
        displayName: 'Create Invoice',
        appName: '',
        accountLabel: null,
        riskClass: 'write',
        details: '{}',
      },
      testHarness.deps,
    )

    expect(testHarness.frames[0]?.input).toMatchObject({ title: 'Approve Create Invoice?' })
    expect(testHarness.frames[0]?.input).not.toHaveProperty('appName')
    expect(testHarness.frames[0]?.input).not.toHaveProperty('accountLabel')
    expect(testHarness.frames[0]?.input).not.toHaveProperty('accountDetail')
  })

  test('app and account labels are sanitized before display', async () => {
    const testHarness = harness({
      timedOut: false,
      decision: { payload: { decision: 'rejected' }, resolvedAt: 2 },
    })

    await requestBrokerApproval(
      ctx,
      {
        binding,
        displayName: 'Create\nInvoice',
        appName: 'Quick\tBooks\u0000',
        accountLabel: 'Finance\nDesk',
        riskClass: 'write',
        details: '{}',
      },
      testHarness.deps,
    )

    expect(testHarness.frames[0]?.input).toMatchObject({
      title: 'Approve Create Invoice in Quick Books?',
      action: 'Create Invoice',
      appName: 'Quick Books',
      accountLabel: 'Finance Desk',
      accountDetail: 'Account: Finance Desk',
    })
  })

  test('denial and timeout close the visible card and do not approve', async () => {
    for (const decision of [
      { timedOut: false as const, decision: { payload: { decision: 'rejected' }, resolvedAt: 2 } },
      { timedOut: true as const, reason: 'timeout' as const },
    ]) {
      const testHarness = harness(decision)
      const result = await requestBrokerApproval(
        ctx,
        {
          binding,
          displayName: 'Create Invoice',
          appName: 'QuickBooks',
          accountLabel: 'Connected',
          riskClass: 'write',
          details: {},
        },
        testHarness.deps,
      )

      expect(result.status).not.toBe('approved')
      expect(testHarness.frames.at(-1)).toMatchObject({ type: 'tool-output-error' })
    }
  })

  test('no active interactive run is unavailable and emits no card or wait', async () => {
    const testHarness = harness(
      { timedOut: false, decision: { payload: { decision: 'approved' }, resolvedAt: 2 } },
      false,
    )
    const result = await requestBrokerApproval(
      ctx,
      {
        binding,
        displayName: 'Create Invoice',
        appName: 'QuickBooks',
        accountLabel: 'Connected',
        riskClass: 'write',
        details: {},
      },
      testHarness.deps,
    )

    expect(result).toEqual({ status: 'unavailable' })
    expect(testHarness.frames).toEqual([])
    expect(testHarness.waits).toEqual([])
  })
})
