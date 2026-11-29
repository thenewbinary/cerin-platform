import assert from 'node:assert/strict'
import test from 'node:test'

import {
  homeAreaPath,
  homeChartAxis,
  homeChartBands,
  homeChartDomain,
  homeChartRuns,
  homeExact,
  homeLinePath,
  homeNiceStep,
} from './businessHomeChartGeometry.ts'

// Identity scales keep path coordinates equal to data units: x is the period, y the value.
const x = (i: number) => i
const y = (v: number) => v

test('mixed-sign stacks build up and down from zero and keep both totals', () => {
  const bands = homeChartBands(
    [
      [3, -2, 4, -1],
      [-1, 5, null, -3],
    ],
    true,
  )

  assert.deepEqual(bands[0], [
    { from: 0, to: 3 },
    { from: 0, to: -2 },
    { from: 3, to: 7 },
    { from: -2, to: -3 },
  ])
  // A missing value has no band and does not move the series above it.
  assert.deepEqual(bands[1], [{ from: 0, to: -1 }, { from: 0, to: 5 }, null, { from: -1, to: -4 }])
  // Positive total 7 and negative total -4 both fit; neither is clipped to zero.
  assert.deepEqual(homeChartDomain(bands), { min: -5, max: 10 })
})

test('unstacked values keep their own sign and the axis spans them', () => {
  const bands = homeChartBands([[-3, 5, null]], false)

  assert.deepEqual(bands[0], [{ from: 0, to: -3 }, { from: 0, to: 5 }, null])
  assert.deepEqual(homeChartDomain(bands), { min: -5, max: 5 })
  assert.deepEqual(homeChartDomain(homeChartBands([[null], [0]], false)), { min: 0, max: 1 })
  assert.deepEqual(homeChartDomain(homeChartBands([[-0.0004]], false)), { min: -0.0005, max: 0 })
})

test('a missing value splits lines and areas; no fill spans the gap', () => {
  const column = homeChartBands([[1], [2], [null], [4], [5], [null], [7]], false).map(
    (row) => row[0],
  )

  assert.deepEqual(homeChartRuns(column), [[0, 1], [3, 4], [6]])
  assert.equal(homeLinePath(column, x, y), 'M0.0 1.0L1.0 2.0M3.0 4.0L4.0 5.0M6.0 7.0')
  const area = homeAreaPath(column, x, y)

  // Each run is its own closed shape back along the zero baseline; the lone point has no area.
  assert.equal(area, 'M0.0 1.0L1.0 2.0L1.0 0.0L0.0 0.0ZM3.0 4.0L4.0 5.0L4.0 0.0L3.0 0.0Z')
  const periods = new Set([...area.matchAll(/[ML](-?[\d.]+) /g)].map((m) => Number(m[1])))

  assert.deepEqual([...periods].sort(), [0, 1, 3, 4])
})

test('a stacked area fills between its own baseline and top, gap by gap', () => {
  const bands = homeChartBands(
    [
      [1, 2],
      [1, null],
      [2, -1],
    ],
    true,
  )
  const lower = bands.map((row) => row[0])
  const upper = bands.map((row) => row[1])

  assert.equal(homeAreaPath(lower, x, y), 'M0.0 1.0L1.0 1.0L2.0 2.0L2.0 0.0L1.0 0.0L0.0 0.0Z')
  // The upper series is missing in the middle period: its area never crosses it, and its
  // negative last value stacks below zero rather than on top of the positive series.
  assert.deepEqual(homeChartRuns(upper), [[0], [2]])
  assert.equal(homeAreaPath(upper, x, y), '')
  assert.equal(homeLinePath(upper, x, y), 'M0.0 3.0M2.0 -1.0')
})

test('exact values keep every digit the source gave', () => {
  assert.equal(homeExact(0.0004), '0.0004')
  assert.equal(homeExact(0.000123456), '0.000123456')
  assert.equal(homeExact(1.234e-7), '1.234e-7')
  assert.equal(homeExact(1234.5678), '1,234.5678')
  assert.equal(homeExact(-2), '-2')
  assert.equal(homeExact(0), '0')
})

const plain = (values: (number | null)[][]) => homeChartBands(values, false)

test('whole-number axes tick on whole numbers and cover the largest day', () => {
  const axis = homeChartAxis(plain([[0], [3], [7], [1]]), { integer: true })

  assert.deepEqual(axis.ticks, [0, 2, 4, 6, 8])
  assert.equal(axis.min, 0)
  assert.equal(axis.max, 8)
  assert.ok(axis.ticks.every(Number.isInteger))
  // One conversation on one day never gets a 0.5 tick.
  assert.deepEqual(homeChartAxis(plain([[1]]), { integer: true }).ticks, [0, 1])
  assert.equal(homeNiceStep(0.25, true), 1)
})

test('an all-zero or empty series still has a drawable axis that starts at zero', () => {
  for (const values of [[[0], [0], [0]], [[null], [null]], []] as (number | null)[][][]) {
    const axis = homeChartAxis(plain(values), { integer: true })

    assert.equal(axis.min, 0)
    assert.ok(axis.max > axis.min)
    assert.deepEqual(axis.ticks, [0, 1])
  }
})

test('signed stacks get round ticks on both sides with a single zero', () => {
  const axis = homeChartAxis(
    homeChartBands(
      [
        [0.0004, -0.0002],
        [3, -5],
      ],
      true,
    ),
  )

  assert.equal(axis.min, -6)
  assert.equal(axis.max, 4)
  assert.equal(axis.ticks.filter((v) => v === 0).length, 1)
  assert.ok(axis.ticks.every((v) => !Object.is(v, -0)))
})

test('tiny decimals keep a fractional step without floating-point noise', () => {
  const axis = homeChartAxis(plain([[0.0001], [0.0003]]))

  assert.deepEqual(axis.ticks, [0, 0.0001, 0.0002, 0.0003])
  assert.ok(axis.ticks.every((v) => String(v).length < 8))
})

test('negative-only values build the axis down from zero', () => {
  const axis = homeChartAxis(plain([[-5], [-1]]))

  assert.equal(axis.max, 0)
  assert.equal(axis.min, -6)
  assert.deepEqual(axis.ticks, [-6, -4, -2, 0])
})
