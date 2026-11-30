/**
 * Geometry for Home's charts, in data units. A band is where one series sits at
 * one period: from its baseline to its value. Stacks follow the sign of each
 * value: positives build up from zero, negatives build down from zero, so both
 * totals stay true. A missing value has no band and adds nothing to the stack.
 */
export type HomeBand = { from: number; to: number }

export function homeChartBands(
  values: readonly (readonly (number | null)[])[],
  stack: boolean,
): (HomeBand | null)[][] {
  return values.map((row) => {
    let up = 0
    let down = 0

    return row.map((v) => {
      if (v === null) return null
      if (!stack) return { from: 0, to: v }
      const from = v < 0 ? down : up
      const to = from + v

      if (v < 0) down = to
      else up = to

      return { from, to }
    })
  })
}

export function homeNiceMax(value: number) {
  if (value <= 0) return 0
  const power = 10 ** Math.floor(Math.log10(value))
  const step = [1, 2, 2.5, 5, 10].find((n) => n * power >= value) ?? 10

  // Rounded so a step such as 2.5 × 0.001 does not carry floating-point noise.
  return Number((step * power).toPrecision(12))
}

/** The value axis always includes zero and every band's ends. */
export function homeChartDomain(bands: readonly (readonly (HomeBand | null)[])[]) {
  const ends = bands.flatMap((row) => row.flatMap((band) => (band ? [band.from, band.to] : [])))
  const high = homeNiceMax(Math.max(0, ...ends))
  const lowest = Math.min(0, ...ends)
  const low = lowest < 0 ? -homeNiceMax(-lowest) : 0

  return { min: low, max: high === 0 && low === 0 ? 1 : high }
}

const clean = (value: number) => Number(value.toPrecision(12))

/** A round tick step near `raw`; whole-number data never gets a fractional step. */
export function homeNiceStep(raw: number, integer = false) {
  if (!Number.isFinite(raw) || raw <= 0) return 1
  const power = 10 ** Math.floor(Math.log10(raw))
  const steps = integer ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10]
  const step = (steps.find((n) => n * power >= raw) ?? 10) * power

  return integer ? Math.max(1, Math.round(step)) : clean(step)
}

/**
 * The value axis with its ticks: always includes zero and every band's ends,
 * and lands on round steps so the gridlines read as whole values.
 */
export function homeChartAxis(
  bands: readonly (readonly (HomeBand | null)[])[],
  { integer = false, count = 4 }: { integer?: boolean; count?: number } = {},
) {
  const ends = bands.flatMap((row) => row.flatMap((band) => (band ? [band.from, band.to] : [])))
  const lo = Math.min(0, ...ends)
  const hi = Math.max(0, ...ends)
  const step = homeNiceStep(lo === hi ? 1 / count : (hi - lo) / count, integer)
  const min = clean(Math.floor(lo / step) * step)
  const max = Math.max(clean(Math.ceil(hi / step) * step), lo === hi ? clean(min + step) : 0)
  const ticks: number[] = []

  for (let k = 0; k <= 20; k++) {
    const v = clean(min + k * step)

    if (v > max + step / 2) break
    ticks.push(v)
  }

  return { min, max: max === min ? min + step : max, ticks }
}

/** Runs of consecutive periods where one series has a value; a missing value breaks the run. */
export function homeChartRuns(column: readonly (HomeBand | null)[]): number[][] {
  const runs: number[][] = []
  let run: number[] = []

  column.forEach((band, i) => {
    if (band) run.push(i)
    else if (run.length) {
      runs.push(run)
      run = []
    }
  })
  if (run.length) runs.push(run)

  return runs
}

type Scale = (value: number) => number
const point = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`

/** The top edge of a series: its value, or the top of its stacked band. */
export function homeLinePath(column: readonly (HomeBand | null)[], x: Scale, y: Scale) {
  return homeChartRuns(column)
    .map((run) => run.map((i, k) => `${k ? 'L' : 'M'}${point(x(i), y(column[i]!.to))}`).join(''))
    .join('')
}

/**
 * The filled region of a series: each run is its own closed shape, along the
 * band's top and back along its baseline, so no fill crosses a missing value.
 */
export function homeAreaPath(column: readonly (HomeBand | null)[], x: Scale, y: Scale) {
  return homeChartRuns(column)
    .filter((run) => run.length > 1)
    .map((run) => {
      const top = run.map((i, k) => `${k ? 'L' : 'M'}${point(x(i), y(column[i]!.to))}`)
      const base = [...run].reverse().map((i) => `L${point(x(i), y(column[i]!.from))}`)

      return `${top.join('')}${base.join('')}Z`
    })
    .join('')
}

/**
 * An exact value as the source gave it: every digit of the number's shortest
 * form, grouped for the reader's locale. Very small or large values keep
 * scientific notation rather than rounding to zero.
 */
export function homeExact(value: number) {
  const text = String(value)

  if (/e/i.test(text)) return text
  const decimals = text.split('.')[1]?.length ?? 0

  return new Intl.NumberFormat(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: Math.min(decimals, 100),
  }).format(value)
}

/** Each period's identity: its x value and which repeat of that value it is. */
export function homePointIds(
  data: readonly Record<string, string | number | null>[],
  xKey: string,
) {
  const seen = new Map<string, number>()

  return data.map((row) => {
    const x = String(row[xKey] ?? '')
    const nth = seen.get(x) ?? 0

    seen.set(x, nth + 1)

    return `${x}\u0000${String(nth)}`
  })
}

/** Labels counted back from the latest period so it is always labelled. */
export function homeXTicks(n: number, plotWidth: number) {
  if (n === 0) return []
  const fit = Math.max(2, Math.floor(plotWidth / 64))
  const step = Math.max(1, Math.ceil(n / fit))
  const ticks: number[] = []

  for (let i = n - 1; i >= 0; i -= step) ticks.push(i)
  // The first period is labelled too when it does not crowd its neighbour.
  if (ticks[ticks.length - 1] !== 0 && ticks[ticks.length - 1] >= step / 2 + 1) ticks.push(0)

  return ticks
}
