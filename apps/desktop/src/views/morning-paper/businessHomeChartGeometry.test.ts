import assert from 'node:assert/strict'
import test from 'node:test'

import {
  homeAreaPath,
  homeChartBands,
  homeChartDomain,
  homeChartRuns,
  homeExact,
  homeLinePath,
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
