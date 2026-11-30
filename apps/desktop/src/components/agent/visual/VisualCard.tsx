import clsx from 'clsx'
import { motion, useReducedMotion } from 'framer-motion'
import { useContext } from 'react'

import { t } from '../../../i18n'

import { VisualHostContext } from './visualHost.ts'
import { checked, formatValue, renderChildren } from './visualProps.ts'

import type { ElementChild } from './openuiSchema.ts'
import type { ComponentRenderProps } from '@openuidev/react-lang'

/*
 * Renderers for the card, its numbers and its status lists. Each one
 * re-checks its props with the catalog normalizer and reads only declared
 * fields, so nothing beyond the signature reaches the DOM, and every model
 * string is React text.
 */

type VisualProps = { title: string; source: string; children: ElementChild[]; asOf?: string }

export function VisualCardView({ props, renderNode }: ComponentRenderProps) {
  const visual = checked<VisualProps>('Visual', props)
  const host = useContext(VisualHostContext)
  const reduce = useReducedMotion() ?? false
  const animate = Boolean(host?.animate) && !reduce

  return (
    <motion.section
      aria-label={
        host?.author ? t('Visual from {name}', { name: host.author }) : t('Visual from the bot')
      }
      data-openui-visual=""
      initial={animate ? { opacity: 0, y: 4 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="my-2 min-w-0 overflow-hidden rounded-lg border border-line-control bg-surface-raised px-3 pt-3 pb-2"
    >
      <div className="text-[13.5px] font-medium text-main">{visual.title}</div>
      <div className="mt-2 space-y-4">
        {renderChildren(props.children, visual.children, renderNode)}
      </div>
      <div className="mt-3 text-[12px] text-tertiary">
        {t('Source: {source}', { source: visual.source })}
        {visual.asOf ? ` · ${t('As of {time}', { time: visual.asOf })}` : ''}
      </div>
    </motion.section>
  )
}

export function StatRowView({ props, renderNode }: ComponentRenderProps) {
  const row = checked<{ stats: ElementChild[] }>('StatRow', props)

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-3">
      {renderChildren(props.stats, row.stats, renderNode)}
    </div>
  )
}

type StatProps = { label: string; value?: number; unit?: string; detail?: string }

export function StatView({ props }: ComponentRenderProps) {
  const stat = checked<StatProps>('Stat', props)

  return (
    <div className="min-w-0">
      <div className="truncate text-[12px] text-tertiary" title={stat.label}>
        {stat.label}
      </div>
      <div
        className={clsx(
          'mt-0.5 font-medium tabular-nums',
          stat.value === undefined ? 'text-[14px] text-tertiary' : 'text-[18px] text-main',
        )}
      >
        {formatValue(stat.value, stat.unit)}
      </div>
      {stat.detail && <div className="mt-0.5 text-[12px] text-secondary">{stat.detail}</div>}
    </div>
  )
}

export function StatusListView({ props, renderNode }: ComponentRenderProps) {
  const list = checked<{ title: string; items: ElementChild[] }>('StatusList', props)

  return (
    <figure className="m-0 min-w-0">
      <figcaption className="mb-1 break-words text-[12.5px] text-secondary">
        {list.title}
      </figcaption>
      <ul className="m-0 list-none divide-y divide-line-control p-0">
        {renderChildren(props.items, list.items, renderNode)}
      </ul>
    </figure>
  )
}

type StatusItemProps = {
  label: string
  state: string
  tone: 'ok' | 'warning' | 'critical' | 'unknown'
  detail?: string
}

const TONES: Record<StatusItemProps['tone'], string> = {
  ok: 'bg-status-success',
  warning: 'bg-status-warning',
  critical: 'bg-status-danger',
  unknown: 'bg-line-control',
}

export function StatusItemView({ props }: ComponentRenderProps) {
  const item = checked<StatusItemProps>('StatusItem', props)

  return (
    <li className="flex min-w-0 items-baseline gap-2 py-1.5 text-[12.5px]">
      {/* The state words carry the meaning; the marker only repeats it. */}
      <span
        aria-hidden
        className={clsx(
          'inline-block size-1.5 shrink-0 -translate-y-px rounded-full',
          TONES[item.tone],
        )}
      />
      <span className="min-w-0 flex-1 truncate text-main" title={item.label}>
        {item.label}
      </span>
      <span className="shrink-0 text-secondary">{item.state}</span>
      {item.detail && (
        <span className="min-w-0 max-w-[45%] truncate text-tertiary" title={item.detail}>
          {item.detail}
        </span>
      )}
    </li>
  )
}

/** Series are read by their chart; on their own they render nothing. */
export function SeriesView() {
  return null
}
