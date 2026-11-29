import { homeAreaPath, homeLinePath } from './businessHomeChartGeometry.ts'

import type { HomeBand } from './businessHomeChartGeometry.ts'
import type { CSSProperties } from 'react'

type Scale = (value: number) => number

// Composition adapted from Panelo (MIT, © 2026 Raycanvas, see PANELO-LICENSE.txt).
/**
 * The drawn values of Home's chart: bars, or lines with a gradient area. The
 * chosen period keeps full colour while the rest step back, as in Panelo's
 * Balance Chart; on lines the chosen point (or the latest, at rest) is ringed.
 */
export function HomeChartSeries({
  uid,
  type,
  series,
  colors,
  bands,
  ids,
  shown,
  stack,
  barWidth,
  width,
  height,
  cx,
  y,
}: {
  uid: string
  type: 'bar' | 'line' | 'area'
  series: readonly { key: string }[]
  colors: readonly string[]
  bands: readonly (readonly (HomeBand | null)[])[]
  ids: readonly string[]
  shown: number | null
  stack: boolean
  barWidth: number
  width: number
  height: number
  cx: Scale
  y: Scale
}) {
  const n = bands.length
  const column = (j: number) => bands.map((row) => row[j] ?? null)
  const gradient = (j: number) => `${uid}-g${String(j)}`

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      aria-hidden
    >
      <defs>
        {series.map((s, j) => (
          <linearGradient key={s.key} id={gradient(j)} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={colors[j]} stopOpacity={0.32} />
            <stop offset="1" stopColor={colors[j]} stopOpacity={0} />
          </linearGradient>
        ))}
      </defs>
      {type === 'bar'
        ? bands.map((row, i) =>
            row.map((part, j) => {
              if (!part) return null
              const x = stack
                ? cx(i) - barWidth / 2
                : cx(i) - (barWidth * series.length) / 2 + barWidth * j + 0.5

              return (
                <rect
                  key={`${ids[i]}:${String(j)}`}
                  className={
                    shown !== null && shown !== i ? 'business-home-bar is-dim' : 'business-home-bar'
                  }
                  x={x}
                  y={Math.min(y(part.from), y(part.to))}
                  width={Math.max(1, barWidth - (stack ? 0 : 1))}
                  height={Math.abs(y(part.from) - y(part.to))}
                  rx={Math.min(3, barWidth / 3)}
                  fill={colors[j]}
                />
              )
            }),
          )
        : series.map((s, j) => {
            const col = column(j)

            return (
              <g key={s.key}>
                {type === 'area' && (
                  <path
                    className="business-home-area"
                    d={homeAreaPath(col, cx, y)}
                    fill={`url(#${gradient(j)})`}
                  />
                )}
                {/* pathLength lets the entrance draw the line from its first day to its last. */}
                <path
                  className="business-home-line"
                  pathLength={1}
                  d={homeLinePath(col, cx, y)}
                  fill="none"
                  stroke={colors[j]}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {col.map((part, i) => {
                  if (part === null) return null
                  const emphasized = shown === null ? i === n - 1 : shown === i

                  // Every source point is marked (a zero sits on the zero line), up to a month of days.
                  return emphasized || n <= 31 ? (
                    <circle
                      key={ids[i]}
                      className={emphasized ? 'business-home-dot is-on' : 'business-home-dot'}
                      style={{ '--i': i } as CSSProperties}
                      cx={cx(i)}
                      cy={y(part.to)}
                      r={emphasized ? 5 : 2.4}
                      fill={colors[j]}
                    />
                  ) : null
                })}
              </g>
            )
          })}
    </svg>
  )
}

/** Exact values for the chosen period, beside its point and flipped past the middle so it stays in the plot. */
export function HomeChartReadout({
  id,
  title,
  rows,
  x,
  middle,
  width,
  top,
}: {
  id: string
  title: string
  rows: readonly { key: string; label: string; color: string; value: string }[]
  x: number
  middle: number
  width: number
  top: number
}) {
  const flip = x > middle

  return (
    <div
      id={id}
      role="tooltip"
      className="business-home-tooltip"
      data-side={flip ? 'left' : 'right'}
      style={
        flip
          ? { right: width - x + 12, top, maxWidth: Math.max(96, x - 12) }
          : { left: x + 12, top, maxWidth: Math.max(96, width - x - 12) }
      }
    >
      <strong>{title}</strong>
      {rows.map((row) => (
        <span key={row.key}>
          <i style={{ background: row.color }} />
          {row.label}
          <b>{row.value}</b>
        </span>
      ))}
    </div>
  )
}

/** Fine dashed value grid with a solid zero, the period labels, and the crosshair or column for the chosen period. */
export function HomeChartAxes({
  width,
  height,
  left,
  right,
  top,
  plotHeight,
  band,
  ticks,
  labels,
  count,
  cursor,
}: {
  width: number
  height: number
  left: number
  right: number
  top: number
  plotHeight: number
  band: number
  ticks: readonly { value: number; y: number; label: string }[]
  labels: readonly { index: number; x: number; label: string }[]
  count: number
  cursor: { x: number; column: boolean } | null
}) {
  const edge = (i: number) =>
    count > 1 && i === 0 ? 'start' : count > 1 && i === count - 1 ? 'end' : 'middle'

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      aria-hidden
    >
      {ticks.map((tick) => (
        <g key={tick.value}>
          <line
            className={
              tick.value === 0 ? 'business-home-grid business-home-grid-zero' : 'business-home-grid'
            }
            x1={left}
            x2={width - right}
            y1={tick.y}
            y2={tick.y}
          />
          <text className="business-home-axis" x={left - 8} y={tick.y + 3.5} textAnchor="end">
            {tick.label}
          </text>
        </g>
      ))}
      {labels.map((label) => (
        <text
          key={label.index}
          className="business-home-axis"
          data-latest={label.index === count - 1 || undefined}
          x={
            edge(label.index) === 'start'
              ? left
              : edge(label.index) === 'end'
                ? width - right
                : label.x
          }
          y={height - 7}
          textAnchor={edge(label.index)}
        >
          {label.label}
        </text>
      ))}
      {cursor && (
        <g
          className="business-home-cursor"
          style={{ transform: `translateX(${String(cursor.x)}px)` }}
        >
          <rect
            className={cursor.column ? 'business-home-column' : 'business-home-column is-soft'}
            x={-band / 2}
            y={top}
            width={band}
            height={plotHeight}
            rx={4}
          />
          {!cursor.column && (
            <line className="business-home-guide" x1={0} x2={0} y1={top} y2={top + plotHeight} />
          )}
        </g>
      )}
    </svg>
  )
}
