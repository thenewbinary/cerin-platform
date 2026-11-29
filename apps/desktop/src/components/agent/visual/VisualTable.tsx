import clsx from 'clsx'
import { useState } from 'react'

import { t } from '../../../i18n'

import { InvalidVisualProps, cellOf, checked } from './visualProps.ts'

import type { Cell } from './visualProps.ts'
import type { ComponentRenderProps } from '@openuidev/react-lang'

const COLLAPSED_ROWS = 10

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
    <div className="min-w-0">
      <div className="max-h-[22rem] overflow-auto scrollbar-thin rounded-md border border-line-control">
        <table className="w-full border-separate border-spacing-0 text-[12.5px]">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-surface-sheet">
            <tr>
              {columns.map((column, index) => (
                <th
                  key={index}
                  scope="col"
                  className="border-b border-line-control px-2.5 py-1.5 text-left font-medium text-main"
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
                      'border-b border-line-control px-2.5 py-1.5 tabular-nums last:[tr:last-child_&]:border-b-0',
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
      <figcaption className="mb-1 truncate text-[12.5px] text-secondary">{table.title}</figcaption>
      <DataTable
        caption={table.title}
        columns={table.columns}
        rows={table.rows.map((row) => row.map((cell) => cellOf(cell)))}
      />
    </figure>
  )
}
