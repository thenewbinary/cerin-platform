import { Fragment, createElement } from 'react'

import { locale, t } from '../../../i18n'

import { normalizeProps } from './openuiSchema.ts'

import type { ElementChild } from './openuiSchema.ts'
import type { ReactNode } from 'react'

/** Thrown by a renderer whose props fail the catalog check; OpenUI reports it and the host falls back. */
export class InvalidVisualProps extends Error {}

/** A component's declared props after the catalog normalizer, or a throw. */
export function checked<T>(name: string, props: unknown): T {
  const value = normalizeProps(name, props)

  if (!value) throw new InvalidVisualProps(name)

  return value as T
}

const numbers = new Intl.NumberFormat(locale, { maximumFractionDigits: 20 })

/** An exact readout; an unknown value says so and is never 0. */
export function formatValue(value: number | null | undefined, unit?: string): string {
  if (value == null) return t('No data')

  return unit ? `${numbers.format(value)} ${unit}` : numbers.format(value)
}

/** Children as OpenUI handed them over, as many as the normalizer checked. */
export function renderChildren(
  original: unknown,
  checkedChildren: readonly ElementChild[],
  renderNode: (value: unknown) => ReactNode,
): ReactNode[] {
  const list: unknown[] = Array.isArray(original) ? original.slice(0, checkedChildren.length) : []

  return list.map((child, index) => createElement(Fragment, { key: index }, renderNode(child)))
}

export type Cell = { text: string; unknown: boolean }

/** A table cell: model text as written, a number formatted exactly, null as "No data". */
export function cellOf(value: string | number | null | undefined, unit?: string): Cell {
  return typeof value === 'string'
    ? { text: value, unknown: false }
    : { text: formatValue(value, unit), unknown: value == null }
}
