import { useId, useRef, useState } from 'react'

import { SERIES_COLORS } from '../../components/chartColors.ts'
import { t } from '../../i18n/index.ts'

import {
  homeAreaPath,
  homeChartBands,
  homeChartDomain,
  homeExact,
  homeLinePath,
} from './businessHomeChartGeometry.ts'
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
}

const W = 480
const LEFT = 38
const RIGHT = 8
const TOP = 10
const BOTTOM = 24
const PLOT_W = W - LEFT - RIGHT

// Three significant digits keep small axis steps apart instead of all reading 0.
const axisNumber = new Intl.NumberFormat(undefined, {
  notation: 'compact',
  maximumSignificantDigits: 3,
})

/**
 * Home's chart. Each period is a focusable point: arrows move between them and
 * show exact values, Enter or Space opens details, Escape hides the values.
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
}: HomeChartProps) {
  const tipId = useId()
  const points = useRef<(SVGRectElement | null)[]>([])
  const H = compact ? 132 : 176
  const PLOT_H = H - TOP - BOTTOM
  // Until a point is chosen, the most recent one takes focus.
  const [active, setActive] = useState<number | null>(null)
  const [tip, setTip] = useState<number | null>(null)
  const n = data.length
  const focusable = Math.min(active ?? n - 1, n - 1)
  const shown = tip !== null && tip < n ? tip : null
  const values = data.map((row) => series.map((s) => homeNumber(row[s.key])))
  // Lines are never stacked: each one plots its own value.
  const stack = Boolean(stacked) && type !== 'line'
  const bands = homeChartBands(values, stack)
  const { min, max } = homeChartDomain(bands)
  const column = (j: number) => bands.map((row) => row[j] ?? null)
  const y = (v: number) => TOP + PLOT_H - ((v - min) / (max - min)) * PLOT_H
  const band = n ? PLOT_W / n : PLOT_W
  const cx = (i: number) => LEFT + band * (i + 0.5)
  const colors = series.map((_, i) => SERIES_COLORS[i % SERIES_COLORS.length])
  const ticks = [...new Set([0, Math.floor((n - 1) / 2), n - 1])].filter((i) => i >= 0 && i < n)
  const describe = (i: number) =>
    [
      homeXLabel(data[i]?.[xKey], true),
      ...series.map((s, j) => {
        const v = values[i]?.[j]

        return `${s.label ?? s.key}: ${typeof v !== 'number' ? t('No data') : homeExact(v)}`
      }),
    ].join(' · ')
  const move = (next: number) => {
    const index = Math.max(0, Math.min(n - 1, next))

    setActive(index)
    setTip(index)
    points.current[index]?.focus()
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
  const barWidth = Math.max(
    2,
    Math.min(22, (band * 0.68) / (stack ? 1 : Math.max(1, series.length))),
  )

  if (n === 0) return null

  return (
    <div
      className="business-home-chart"
      role="group"
      aria-label={`${label}. ${t('Use arrow keys to inspect values.')}`}
      onPointerLeave={() => {
        if (!points.current.includes(document.activeElement as SVGRectElement)) setTip(null)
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
      <svg viewBox={`0 0 ${String(W)} ${String(H)}`}>
        <g aria-hidden>
          {(min < 0 ? [min, 0, max] : [0, max / 2, max]).map((v) => (
            <g key={v}>
              <line className="business-home-grid" x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} />
              <text className="business-home-axis" x={LEFT - 6} y={y(v) + 3} textAnchor="end">
                {axisNumber.format(v)}
              </text>
            </g>
          ))}
          {ticks.map((i) => (
            <text
              key={i}
              className="business-home-axis"
              x={cx(i)}
              y={H - 6}
              textAnchor={n > 2 && i === 0 ? 'start' : n > 2 && i === n - 1 ? 'end' : 'middle'}
            >
              {homeXLabel(data[i]?.[xKey])}
            </text>
          ))}
          {shown !== null && (
            <line
              className="business-home-guide"
              x1={cx(shown)}
              x2={cx(shown)}
              y1={TOP}
              y2={TOP + PLOT_H}
            />
          )}
          {type === 'bar'
            ? bands.map((row, i) =>
                row.map((band, j) => {
                  if (!band) return null
                  const x = stack
                    ? cx(i) - barWidth / 2
                    : cx(i) - (barWidth * series.length) / 2 + barWidth * j + 0.5

                  return (
                    <rect
                      key={`${String(i)}:${String(j)}`}
                      x={x}
                      y={Math.min(y(band.from), y(band.to))}
                      width={Math.max(1, barWidth - (stack ? 0 : 1))}
                      height={Math.abs(y(band.from) - y(band.to))}
                      rx={2}
                      fill={colors[j]}
                    />
                  )
                }),
              )
            : series.map((s, j) => (
                <g key={s.key}>
                  {type === 'area' && (
                    <path d={homeAreaPath(column(j), cx, y)} fill={colors[j]} opacity={0.14} />
                  )}
                  <path
                    d={homeLinePath(column(j), cx, y)}
                    fill="none"
                    stroke={colors[j]}
                    strokeWidth={2}
                  />
                  {column(j).map((band, i) =>
                    band === null ? null : (
                      <circle
                        key={i}
                        cx={cx(i)}
                        cy={y(band.to)}
                        r={shown === i ? 3.6 : n > 40 ? 0 : 2.2}
                        fill={colors[j]}
                      />
                    ),
                  )}
                </g>
              ))}
        </g>
        <g>
          {data.map((_, i) => (
            <rect
              key={i}
              ref={(el) => {
                points.current[i] = el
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
              onFocus={() => {
                setActive(i)
                setTip(i)
              }}
              onBlur={() => setTip((current) => (current === i ? null : current))}
              onPointerEnter={() => setTip(i)}
              onClick={() => onActivate?.(i)}
              onKeyDown={(event) => onKeyDown(event, i)}
            />
          ))}
        </g>
      </svg>
      {shown !== null && (
        <div
          id={tipId}
          role="tooltip"
          className="business-home-tooltip"
          style={{ left: `${String(Math.max(14, Math.min(86, (cx(shown) / W) * 100)))}%` }}
        >
          <strong>{homeXLabel(data[shown]?.[xKey], true)}</strong>
          {series.map((s, j) => {
            const v = values[shown]?.[j]

            return (
              <span key={s.key}>
                {series.length > 1 && <i style={{ background: colors[j] }} />}
                {s.label ?? s.key}
                <b>{typeof v !== 'number' ? t('No data') : homeExact(v)}</b>
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}
