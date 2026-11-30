import clsx from 'clsx'
import { useState } from 'react'

import { t } from '../../../i18n'

import { InvalidVisualProps, cellOf, checked } from './visualProps.ts'

import type { Cell } from './visualProps.ts'
import type { ComponentRenderProps } from '@openuidev/react-lang'

const COLLAPSED_ROWS = 10

// Shadows that appear only at an edge with more content beyond it (covers scroll with the content, shadows stay put).
const SCROLL_SHADOWS = {
  background: [
    'linear-gradient(to right, rgb(var(--color-surface-raised)) 30%, rgba(var(--color-surface-raised), 0)) left center / 28px 100% no-repeat local',
    'linear-gradient(to left, rgb(var(--color-surface-raised)) 30%, rgba(var(--color-surface-raised), 0)) right center / 28px 100% no-repeat local',
    'radial-gradient(farthest-side at 0 50%, rgba(0, 0, 0, 0.32), transparent) left center / 10px 100% no-repeat scroll',
    'radial-gradient(farthest-side at 100% 50%, rgba(0, 0, 0, 0.32), transparent) right center / 10px 100% no-repeat scroll',
    'rgb(var(--color-surface-raised))',
  ].join(', '),
} as const

/** A read-only table; a long one shows its first rows until expanded. */
export function DataTable({
  caption,
  columns,
  rows,
}: {
  caption: string
  columns: string[]
  rows: Cell[][]
}) {
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? rows : rows.slice(0, COLLAPSED_ROWS)

  return (
    <div className="@container min-w-0">
      {/* A table wider than the card scrolls here: focusable so keys scroll it, with edge shadows that show more is off to the side. */}
      <div
        role="region"
        aria-label={caption}
        tabIndex={0}
        className="max-h-[22rem] overflow-auto scrollbar-thin rounded-md border border-line-control outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
        style={SCROLL_SHADOWS}
      >
        <table className="w-full border-separate border-spacing-0 text-[12.5px]">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-surface-sheet">
            <tr>
              {columns.map((column, index) => (
                <th
                  key={index}
                  scope="col"
                  className="border-b border-line-control px-1.5 py-1.5 text-left align-bottom font-medium text-main [overflow-wrap:anywhere] @[22rem]:px-2.5"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, cellIndex) => (
                  <td
                    key={cellIndex}
                    className={clsx(
                      'border-b border-line-control px-1.5 py-1.5 tabular-nums last:[tr:last-child_&]:border-b-0 @[22rem]:px-2.5',
                      cell.unknown ? 'text-tertiary' : 'text-main',
                    )}
                  >
                    {cell.text}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > COLLAPSED_ROWS && (
        <div className="mt-1.5 flex items-center gap-2 text-[12px] text-tertiary">
          <span>
            {t('Showing {shown} of {total} rows.', { shown: shown.length, total: rows.length })}
          </span>
          <button
            type="button"
            onClick={() => setExpanded((open) => !open)}
            aria-expanded={expanded}
            className="rounded text-secondary underline-offset-2 outline-none hover:text-main hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
          >
            {expanded ? t('Show fewer') : t('Show all')}
          </button>
        </div>
      )}
    </div>
  )
}

type TableProps = { title: string; columns: string[]; rows: (string | number | null)[][] }

export function TableView({ props }: ComponentRenderProps) {
  const table = checked<TableProps>('Table', props)

  if (table.rows.some((row) => row.length !== table.columns.length))
    throw new InvalidVisualProps('Table')

  return (
    <figure className="m-0 min-w-0">
      <figcaption className="mb-1 break-words text-[12.5px] text-secondary">
        {table.title}
      </figcaption>
      <DataTable
        caption={table.title}
        columns={table.columns}
        rows={table.rows.map((row) => row.map((cell) => cellOf(cell)))}
      />
    </figure>
  )
}
