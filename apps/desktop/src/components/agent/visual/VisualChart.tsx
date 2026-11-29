import { Toggle } from '@base-ui/react/toggle'
import { ToggleGroup } from '@base-ui/react/toggle-group'
import { useState } from 'react'

import { t } from '../../../i18n'
import { ChartPlot } from '../../ChartPlot'

import { InvalidVisualProps, cellOf, checked } from './visualProps.ts'
import { DataTable } from './VisualTable.tsx'

import type { ElementChild } from './openuiSchema.ts'
import type { ChartPayload } from '../chartPayload'
import type { ComponentRenderProps } from '@openuidev/react-lang'

type ChartProps = {
  title: string
  labels: string[]
  series: ElementChild[]
  unit?: string
  stacked?: boolean
}
type SeriesProps = { name: string; values: (number | null)[] }
type View = 'chart' | 'table'

const SEGMENT =
  'inline-flex h-6 items-center justify-center px-2 text-[12px] text-secondary outline-none transition-colors hover:text-main focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus data-[pressed]:bg-state-selected data-[pressed]:text-main motion-reduce:transition-none'

/** Chart or table of the same values; local to this card, it never sends anything. */
function ViewSwitch({ view, onView }: { view: View; onView: (view: View) => void }) {
  return (
    <ToggleGroup<View>
      value={[view]}
      onValueChange={(value) => {
        const chosen = value.at(0)

        if (chosen) onView(chosen)
      }}
      aria-label={t('Visual view')}
      className="inline-flex shrink-0 divide-x divide-line-control overflow-hidden rounded-md border border-line-control"
    >
      <Toggle value="chart" className={SEGMENT}>
        {t('Chart')}
      </Toggle>
      <Toggle value="table" className={SEGMENT}>
        {t('Table')}
      </Toggle>
    </ToggleGroup>
  )
}

const NAMES = { line: 'LineChart', area: 'AreaChart', bar: 'BarChart' } as const

/** A line, area or bar chart drawn by the same plot as the `render_chart` cards. */
function VisualChart({ type, props }: { type: ChartPayload['type']; props: unknown }) {
  const name = NAMES[type]
  const chart = checked<ChartProps>(name, props)
  const series = chart.series.map((child) => checked<SeriesProps>('Series', child.props))
  const [view, setView] = useState<View>('chart')

  // One value per label; a mismatch would draw a misleading line.
  if (series.some((s) => s.values.length !== chart.labels.length))
    throw new InvalidVisualProps(name)
  const keys = series.map((_, index) => `s${String(index)}`)
  const payload: ChartPayload = {
    type,
    title: chart.title,
    xKey: 'label',
    stacked: chart.stacked === true,
    series: series.map((s, index) => ({ key: keys[index], label: s.name })),
    data: chart.labels.map((label, row) => {
      const point: Record<string, string | number | null> = { label }

      series.forEach((s, index) => {
        point[keys[index]] = s.values[row]
      })

      return point
    }),
  }

  return (
    <figure className="m-0 min-w-0">
      {/* The whole title and unit always show: on a narrow card they wrap, and the switch moves under them. */}
      <div className="mb-1 flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
        <figcaption className="min-w-[min(100%,9rem)] flex-1 break-words text-[12.5px] leading-[18px] text-secondary">
          {chart.title}
          {chart.unit ? (
            <span className="whitespace-nowrap text-tertiary"> · {chart.unit}</span>
          ) : null}
        </figcaption>
        <ViewSwitch view={view} onView={setView} />
      </div>
      {view === 'chart' ? (
        <ChartPlot payload={payload} unit={chart.unit} />
      ) : (
        <DataTable
          caption={chart.title}
          columns={['', ...series.map((s) => s.name)]}
          rows={chart.labels.map((label, row) => [
            cellOf(label),
            ...series.map((s) => cellOf(s.values[row], chart.unit)),
          ])}
        />
      )}
    </figure>
  )
}

export function LineChartView({ props }: ComponentRenderProps) {
  return <VisualChart type="line" props={props} />
}

export function AreaChartView({ props }: ComponentRenderProps) {
  return <VisualChart type="area" props={props} />
}

export function BarChartView({ props }: ComponentRenderProps) {
  return <VisualChart type="bar" props={props} />
}
