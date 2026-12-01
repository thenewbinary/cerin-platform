// Drawing on a screenshot: strokes are kept in image pixels, so the canvas can
// be shown at any size and still export at the screenshot's own resolution.

export type Point = { x: number; y: number }
export type Stroke = Point[]

/** The pen colour, the same accent comment mode marks elements with. */
export const PEN_COLOR = '#d97757'

/** A line about 3 px wide on screen for a typical page screenshot. */
export function penWidth(image: { width: number }): number {
  return Math.max(3, Math.round(image.width / 300))
}

/**
 * Where a pointer lands in image pixels, given the box the canvas is shown in.
 * Points outside the image are pulled onto its edge.
 */
export function toImagePoint(
  pointer: { clientX: number; clientY: number },
  box: { left: number; top: number; width: number; height: number },
  image: { width: number; height: number },
): Point | null {
  if (box.width <= 0 || box.height <= 0) return null
  const x = ((pointer.clientX - box.left) / box.width) * image.width
  const y = ((pointer.clientY - box.top) / box.height) * image.height

  return {
    x: Math.min(image.width, Math.max(0, x)),
    y: Math.min(image.height, Math.max(0, y)),
  }
}

/** A PNG of `box` cut from `png`, pixel for pixel. */
export async function cropPng(
  png: Blob,
  box: { x: number; y: number; width: number; height: number },
): Promise<Blob> {
  const bitmap = await createImageBitmap(png, box.x, box.y, box.width, box.height)
  const canvas = new OffscreenCanvas(box.width, box.height)

  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  bitmap.close()

  return canvas.convertToBlob({ type: 'image/png' })
}

/** Paints the screenshot and every stroke over it. */
export function paint(
  context: CanvasRenderingContext2D,
  image: CanvasImageSource & { width: number; height: number },
  strokes: Stroke[],
) {
  context.clearRect(0, 0, image.width, image.height)
  context.drawImage(image, 0, 0)
  context.strokeStyle = PEN_COLOR
  context.fillStyle = PEN_COLOR
  context.lineWidth = penWidth(image)
  context.lineCap = 'round'
  context.lineJoin = 'round'
  for (const stroke of strokes) {
    const [first, ...rest] = stroke

    if (!first) continue
    if (rest.length === 0) {
      // A tap leaves a dot.
      context.beginPath()
      context.arc(first.x, first.y, context.lineWidth / 2, 0, Math.PI * 2)
      context.fill()
      continue
    }
    context.beginPath()
    context.moveTo(first.x, first.y)
    for (const point of rest) context.lineTo(point.x, point.y)
    context.stroke()
  }
}
