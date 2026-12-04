import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  basePlanVcpus,
  blockedStart,
  boxRows,
  chartTicks,
  planFits,
  tickLabel,
} from './billingPresentation.ts'

import type { AgentDevice, BillingSummary, BoxUsage } from '../../api/device-types.ts'

const usage = (boxes: BoxUsage['boxes'], usedVcpus: number): BoxUsage => ({
  limitVcpus: 12,
  subscribed: true,
  usedVcpus,
  boxVcpus: 4,
  boxes,
  billingUrl: null,
})
const device = (label: string, sandboxId: string) =>
  ({
    deviceId: label,
    label,
    platform: 'linux',
    box: { provider: 'instabox', sandboxId, state: 'running' },
  }) as AgentDevice

test('own Boxes by name and size, teammates running Boxes as one row', () => {
  const rows = boxRows(
    usage(
      [
        { sandboxId: 'a', vcpus: 2, running: true },
        { sandboxId: 'b', vcpus: 8, running: false },
        { sandboxId: 'c', vcpus: 4, running: true },
        { sandboxId: 'd', vcpus: 3, running: true },
        { sandboxId: 'e', vcpus: 8, running: false },
      ],
      9,
    ),
    [device('Box 1', 'a'), device('Build box', 'b')],
  )

  assert.deepEqual(
    rows.map(({ name, vcpus, running }) => [name, vcpus, running]),
    [
      ['Box 1', 2, true],
      ['Build box', 8, false],
      ["Teammates' computers", 7, true],
    ],
  )
})

test('a paused Box that does not fit names itself, else a new Box, else nothing', () => {
  const rows = boxRows(usage([{ sandboxId: 'b', vcpus: 8, running: false }], 9), [
    device('Build box', 'b'),
  ])

  assert.equal(blockedStart(usage([], 9), rows), 'Starting Build box needs 8 vCPU; 3 free.')
  assert.equal(blockedStart(usage([], 9), []), 'A new 4 vCPU computer won’t fit; 3 vCPU free.')
  assert.equal(blockedStart(usage([], 2), []), null)
})

test('chart ticks: 4-hourly for 24h, daily for 7d, every 5 days for 30d, each with its own label', () => {
  const to = new Date(2026, 9, 16, 13, 30).getTime()
  const day = 24 * 3_600_000

  for (const [range, span, count] of [
    ['1d', day, 6],
    ['7d', 7 * day, 7],
    ['30d', 30 * day, 6],
  ] as const) {
    const labels = chartTicks(to - span, to, range).map((at) => tickLabel(at, range))

    assert.equal(labels.length, count, range)
    assert.equal(new Set(labels).size, count, range)
  }
})

test('planFits marks the current plan, dims plans too small for the need, and recommends the smallest that fits', () => {
  const plans = [{ vcpus: 2 }, { vcpus: 4, recommended: true }, { vcpus: 8 }]

  assert.deepEqual(planFits(plans, 4, 6), [
    { state: 'short', recommended: false },
    { state: 'current', recommended: false },
    { state: 'fits', recommended: true },
  ])
  assert.deepEqual(
    planFits(plans, null).map((fit) => fit.recommended),
    [false, true, false],
  )
  assert.deepEqual(
    planFits(plans, 4).map((fit) => fit.state),
    ['fits', 'current', 'fits'],
  )
})

test('the base plan, not the pooled limit, names the plan; a standalone box alone has none', () => {
  const plan = (vcpus: number, baseVcpus?: number | null): BillingSummary['plan'] => ({
    vcpus,
    ...(baseVcpus === undefined ? {} : { baseVcpus }),
    status: 'active',
    currentPeriodEnd: null,
    cancelAt: null,
    card: null,
  })
  const pooled = { ...usage([], 0), limitVcpus: 4 }

  // Starter plus one +2 vCPU box is still Starter.
  assert.equal(basePlanVcpus(pooled, plan(4, 2), true), 2)
  assert.equal(basePlanVcpus(pooled, plan(2, null), true), null)
  // An older backend sends no baseVcpus.
  assert.equal(basePlanVcpus(pooled, plan(4), true), 4)
  // Billing being read hasn't loaded or failed: no guess.
  assert.equal(basePlanVcpus(pooled, undefined, true), null)
  // A member never reads billing and has only the limit.
  assert.equal(basePlanVcpus(pooled, undefined, false), 4)
})
