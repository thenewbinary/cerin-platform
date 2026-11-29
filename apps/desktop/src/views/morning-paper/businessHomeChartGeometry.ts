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
