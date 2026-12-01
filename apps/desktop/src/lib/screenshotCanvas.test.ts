import assert from 'node:assert/strict'
import { test } from 'node:test'

import { paint, penWidth, toImagePoint } from './screenshotCanvas.ts'

test('a pointer maps to image pixels however large the canvas is shown', () => {
  const box = { left: 100, top: 50, width: 400, height: 300 }
  const image = { width: 1600, height: 1200 }

  assert.deepEqual(toImagePoint({ clientX: 300, clientY: 200 }, box, image), { x: 800, y: 600 })
  assert.deepEqual(toImagePoint({ clientX: 100, clientY: 50 }, box, image), { x: 0, y: 0 })
  // A stroke dragged past the edge stays on the image.
  assert.deepEqual(toImagePoint({ clientX: 900, clientY: -10 }, box, image), { x: 1600, y: 0 })
  assert.equal(toImagePoint({ clientX: 1, clientY: 1 }, { ...box, width: 0 }, image), null)
})

test('the pen scales with the screenshot', () => {
  assert.equal(penWidth({ width: 200 }), 3)
  assert.equal(penWidth({ width: 2400 }), 8)
})

test('painting draws the image first, then each stroke, and a tap as a dot', () => {
  const calls: string[] = []
  const context = new Proxy(
    {},
    {
      get: (_, name) =>
        typeof name === 'string'
          ? (...args: unknown[]) => calls.push(`${name}(${args.length})`)
          : undefined,
      set: () => true,
    },
  ) as CanvasRenderingContext2D
  const image = { width: 300, height: 200 } as CanvasImageSource & { width: number; height: number }

  paint(context, image, [
    [{ x: 1, y: 1 }],
    [
      { x: 0, y: 0 },
      { x: 5, y: 5 },
      { x: 9, y: 2 },
    ],
    [],
  ])
  assert.deepEqual(calls, [
    'clearRect(4)',
    'drawImage(3)',
    'beginPath(0)',
    'arc(5)',
    'fill(0)',
    'beginPath(0)',
    'moveTo(2)',
    'lineTo(2)',
    'lineTo(2)',
    'stroke(0)',
  ])
})
