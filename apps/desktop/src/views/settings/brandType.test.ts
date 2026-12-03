import assert from 'node:assert/strict'
import { test } from 'node:test'

import { contrastRatio, inkOn, legibleOn } from './brandType.ts'

const hex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`.toUpperCase()

test('legibleOn falls back to ink that meets WCAG AA on mid-grays and the extremes', () => {
  for (const bg of ['#797979', '#767676', '#000000', '#FFFFFF']) {
    const ratio = contrastRatio(bg, legibleOn(bg, bg))

    assert.ok(ratio >= 4.5, `${bg} got ${legibleOn(bg, bg)} at ${ratio.toFixed(2)}:1`)
  }
})

test('inkOn keeps near-black where it clears AA and uses pure black where it does not', () => {
  assert.equal(inkOn('#FFFFFF'), '#111113')
  assert.equal(inkOn('#000000'), '#FFFFFF')
  assert.equal(inkOn('#797979'), '#000000')
})

test('inkOn reaches 4.5:1 on every gray and across an RGB grid', () => {
  const steps = Array.from({ length: 52 }, (_, i) => i * 5)

  for (let v = 0; v <= 255; v++) assert.ok(contrastRatio(hex(v, v, v), inkOn(hex(v, v, v))) >= 4.5)
  for (const r of steps)
    for (const g of steps)
      for (const b of steps) {
        const bg = hex(r, g, b)

        assert.ok(contrastRatio(bg, inkOn(bg)) >= 4.5, bg)
      }
})
