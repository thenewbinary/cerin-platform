// Chart composition adapted from Panelo's Revenue Lines and Balance Chart (MIT, © 2026 Raycanvas,
// see PANELO-LICENSE.txt): fine dashed grid, gradient area, an emphasized point with a crosshair,
// and a readout that sits beside the point and flips past the middle so it never leaves the plot.
import { useId, useLayoutEffect, useRef, useState } from 'react'

import { SERIES_COLORS } from '../../components/chartColors.ts'
import { t } from '../../i18n/index.ts'

import {
  homeChartAxis,
  homeChartBands,
  homeExact,
  homePointIds,
  homeXTicks,
} from './businessHomeChartGeometry.ts'
import { HomeChartAxes, HomeChartReadout, HomeChartSeries } from './businessHomeChartSeries.tsx'
import { homeNumber, homeXLabel } from './businessHomeFormat.ts'

import type { KeyboardEvent } from 'react'

type Value = string | number | null

export type HomeChartProps = {
  /** Accessible name of the chart. */
  label: string
  type: 'bar' | 'line' | 'area'
  xKey: string
  series: { key: string; label?: string }[]
  data: Record<string, Value>[]
  stacked?: boolean
  /** Enter, Space or a click on a point. */
  onActivate?: (index: number) => void
  /** A shorter plot for supporting cards. */
  compact?: boolean
  /** The taller plot that leads a page. */
  hero?: boolean
  /** Whole-number data: ticks land on whole numbers. */
  integer?: boolean
  /** The x value that reads as Today on the axis. */
  today?: string
}

const TOP = 12
const BOTTOM = 26
const RIGHT = 6
const FALLBACK_WIDTH = 520

// Three significant digits keep small axis steps apart instead of all reading 0.
const axisNumber = new Intl.NumberFormat(undefined, {
  notation: 'compact',
  maximumSignificantDigits: 3,
})

/**
 * Home's chart. Each period is a focusable point: arrows move between them and
 * show exact values, Enter or Space opens details, Escape hides the values. The
 * chosen point is remembered by its x value, so a refresh or a range change
 * keeps the same day rather than the same position.
 */
export function HomeChart({
  label,
  type,
  xKey,
  series,
  data,
  stacked,
  onActivate,
  compact = false,
  hero = false,
  integer = false,
  today,
}: HomeChartProps) {
  const uid = useId().replace(/[^\w-]/g, '')
  const tipId = `${uid}-tip`
  const box = useRef<HTMLDivElement>(null)
  const points = useRef(new Map<string, SVGRectElement>())
  const [measured, setMeasured] = useState(0)
  const [active, setActive] = useState<string | null>(null)
  const [tip, setTip] = useState<string | null>(null)

  useLayoutEffect(() => {
    const el = box.current

    if (!el) return
    const read = () => setMeasured(Math.round(el.getBoundingClientRect().width))

    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)

    observer.observe(el)

    return () => observer.disconnect()
  }, [data.length > 0])

  const W = measured > 40 ? measured : FALLBACK_WIDTH
  // A leading chart keeps its shape as the card narrows, so a stacked Home leaves room below it.
  const H = hero ? Math.round(Math.min(240, Math.max(156, W * 0.34))) : compact ? 140 : 184
  const PLOT_H = H - TOP - BOTTOM
  const n = data.length
  const ids = homePointIds(data, xKey)
  const values = data.map((row) => series.map((s) => homeNumber(row[s.key])))
  // Lines are never stacked: each one plots its own value.
  const stack = Boolean(stacked) && type !== 'line'
  const bands = homeChartBands(values, stack)
  const { min, max, ticks } = homeChartAxis(bands, { integer })
  const LEFT = Math.max(22, Math.max(...ticks.map((v) => axisNumber.format(v).length)) * 6.4 + 10)
  const PLOT_W = Math.max(1, W - LEFT - RIGHT)
  const y = (v: number) => TOP + PLOT_H - ((v - min) / (max - min)) * PLOT_H
  const band = n ? PLOT_W / n : PLOT_W
  const cx = (i: number) => LEFT + band * (i + 0.5)
  const colors = series.map((_, i) => SERIES_COLORS[i % SERIES_COLORS.length])
  const activeIndex = active === null ? -1 : ids.indexOf(active)
  const focusable = activeIndex >= 0 ? activeIndex : n - 1
  const tipIndex = tip === null ? -1 : ids.indexOf(tip)
  const shown = tipIndex >= 0 ? tipIndex : null
  const known = values.flat().filter((v): v is number => v !== null)
  const blank =
    known.length === 0
      ? t('No data')
      : known.every((v) => v === 0)
        ? t('Every value here is 0.')
        : null
  const describe = (i: number) =>
    [
      homeXLabel(data[i]?.[xKey], true),
      ...series.map((s, j) => {
        const v = values[i]?.[j]

        return `${s.label ?? s.key}: ${typeof v !== 'number' ? t('No data') : homeExact(v)}`
      }),
    ].join(' · ')
  const xLabel = (i: number) => {
    const x = data[i]?.[xKey]

    return today !== undefined && x === today ? t('Today') : homeXLabel(x)
  }
  const show = (i: number) => {
    setActive(ids[i])
    setTip(ids[i])
  }
  const move = (next: number) => {
    const index = Math.max(0, Math.min(n - 1, next))

    show(index)
    points.current.get(ids[index])?.focus()
  }
  const onKeyDown = (event: KeyboardEvent<SVGRectElement>, i: number) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') move(i + 1)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') move(i - 1)
    else if (event.key === 'Home') move(0)
    else if (event.key === 'End') move(n - 1)
    else if (event.key === 'Escape') {
      if (tip === null) return
      setTip(null)
      event.stopPropagation()
    } else if ((event.key === 'Enter' || event.key === ' ') && onActivate) {
      setTip(null)
      onActivate(i)
    } else return
    event.preventDefault()
  }
  const groups = stack ? 1 : Math.max(1, series.length)
  const barWidth = Math.max(2, Math.min(hero ? 26 : 20, (band * 0.62) / groups))
  // Redraws when the periods change (a new range or a new day), never on a poll with the same days.
  const entry = `${String(n)}:${ids[0] ?? ''}`

  if (n === 0) return null

  return (
    <div
      className="business-home-chart"
      data-size={hero ? 'hero' : compact ? 'compact' : 'default'}
      role="group"
      aria-label={`${label}. ${t('Use arrow keys to inspect values.')}`}
      onPointerLeave={() => {
        const focused = document.activeElement as SVGRectElement | null

        if (!focused || ![...points.current.values()].includes(focused)) setTip(null)
      }}
    >
      {series.length > 1 && (
        <div className="business-home-legend" aria-hidden>
          {series.map((s, i) => (
            <span key={s.key}>
              <i style={{ background: colors[i] }} />
              {s.label ?? s.key}
            </span>
          ))}
        </div>
      )}
      <div className="business-home-plot" ref={box} style={{ height: H }}>
        <HomeChartAxes
          width={W}
          height={H}
          left={LEFT}
          right={RIGHT}
          top={TOP}
          plotHeight={PLOT_H}
          band={band}
          ticks={ticks.map((v) => ({ value: v, y: y(v), label: axisNumber.format(v) }))}
          labels={homeXTicks(n, PLOT_W).map((i) => ({ index: i, x: cx(i), label: xLabel(i) }))}
          count={n}
          cursor={shown === null ? null : { x: cx(shown), column: type === 'bar' }}
        />
        <div className="business-home-series" data-type={type} key={entry}>
          <HomeChartSeries
            uid={uid}
            type={type}
            series={series}
            colors={colors}
            bands={bands}
            ids={ids}
            shown={shown}
            stack={stack}
            barWidth={barWidth}
            width={W}
            height={H}
            cx={cx}
            y={y}
          />
        </div>
        <svg
          className="business-home-hits"
          width={W}
          height={H}
          viewBox={`0 0 ${String(W)} ${String(H)}`}
        >
          {data.map((_, i) => (
            <rect
              key={ids[i]}
              ref={(el) => {
                if (el) points.current.set(ids[i], el)
                else points.current.delete(ids[i])
              }}
              className="business-home-chart-point"
              x={LEFT + band * i}
              y={TOP}
              width={band}
              height={PLOT_H}
              tabIndex={i === focusable ? 0 : -1}
              role={onActivate ? 'button' : 'img'}
              aria-label={onActivate ? `${describe(i)}. ${t('Open details')}` : describe(i)}
              aria-describedby={shown === i ? tipId : undefined}
              onFocus={() => show(i)}
              onBlur={() => setTip((current) => (current === ids[i] ? null : current))}
              onPointerEnter={() => setTip(ids[i])}
              onClick={() => onActivate?.(i)}
              onKeyDown={(event) => onKeyDown(event, i)}
            />
          ))}
        </svg>
        {blank !== null && (
          <p
            className="business-home-plot-note"
            style={{ left: LEFT, right: RIGHT, top: TOP, height: PLOT_H }}
          >
            {blank}
          </p>
        )}
        {shown !== null && (
          <HomeChartReadout
            id={tipId}
            title={homeXLabel(data[shown]?.[xKey], true)}
            x={cx(shown)}
            middle={LEFT + PLOT_W / 2}
            width={W}
            top={TOP}
            rows={series.map((s, j) => {
              const v = values[shown]?.[j]

              return {
                key: s.key,
                label: s.label ?? s.key,
                color: colors[j],
                value: typeof v !== 'number' ? t('No data') : homeExact(v),
              }
            })}
          />
        )}
      </div>
    </div>
  )
}
