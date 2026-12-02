import { Toggle } from '@base-ui/react/toggle'
import { ToggleGroup } from '@base-ui/react/toggle-group'
import { X } from 'lucide-react'
import { useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { addChips } from './brandKit'
import { inputClasses } from './styles'

import type { ReactNode } from 'react'

/** One titled block of the Brand Kit board; `actions` sit on the right of its title. */
export function BrandKitCard({
  title,
  description,
  actions,
  className = 'border-line-control bg-surface',
  children,
}: {
  title: string
  description?: string
  actions?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={`@container flex flex-col rounded-2xl border p-5 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-main">{title}</h2>
          {description && <p className="mt-1 text-[12.5px] text-tertiary">{description}</p>}
        </div>
        {actions}
      </div>
      <div className="mt-4 flex flex-1 flex-col gap-4">{children}</div>
    </section>
  )
}

const SEGMENT =
  'inline-flex h-7 items-center px-2.5 text-[12px] text-secondary outline-none transition-colors duration-[120ms] motion-reduce:transition-none hover:text-main focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus data-[pressed]:bg-state-selected data-[pressed]:text-main'

/** A small one-of-several switch, such as the backdrop a preview is shown on. */
export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <ToggleGroup
      value={[value]}
      onValueChange={(next) => {
        const chosen = next[0] as T | undefined

        if (chosen) onChange(chosen)
      }}
      aria-label={label}
      className="inline-flex shrink-0 divide-x divide-line-control overflow-hidden rounded-md border border-line-control"
    >
      {options.map((option) => (
        <Toggle key={option.value} value={option.value} className={SEGMENT}>
          {option.label}
        </Toggle>
      ))}
    </ToggleGroup>
  )
}

/**
 * Short phrases as removable chips. Enter, a comma or leaving the field adds what
 * was typed; a pasted comma- or line-separated list adds each phrase.
 */
export function ChipListField({
  label,
  hint,
  placeholder,
  values,
  max,
  tone = 'neutral',
  onChange,
}: {
  label: string
  hint?: string
  placeholder: string
  values: string[]
  max: { items: number; length: number }
  tone?: 'neutral' | 'positive' | 'negative'
  onChange: (values: string[]) => void
}) {
  const [text, setText] = useState('')
  const full = values.length >= max.items
  const commit = () => {
    if (!text.trim()) return
    onChange(addChips(values, text, max))
    setText('')
  }
  const chipTone =
    tone === 'positive'
      ? 'text-status-success'
      : tone === 'negative'
        ? 'text-status-danger line-through decoration-1'
        : 'text-main'

  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="text-[12.5px] font-medium text-secondary">{label}</span>
        <span className="text-[11.5px] tabular-nums text-tertiary">
          {values.length}/{max.items}
        </span>
      </div>
      {values.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1.5" aria-label={label}>
          {values.map((value) => (
            <li
              key={value}
              className="flex items-center gap-1 rounded-full border border-line-control bg-surface-sunken py-0.5 pl-2.5 pr-1 text-[12.5px]"
            >
              <span className={chipTone}>{value}</span>
              <IconButton
                size="sm"
                label={t('Remove {value}', { value })}
                icon={<X />}
                onClick={() => onChange(values.filter((v) => v !== value))}
              />
            </li>
          ))}
        </ul>
      )}
      <input
        value={text}
        disabled={full}
        placeholder={full ? t('List is full') : placeholder}
        aria-label={label}
        className={inputClasses}
        onChange={(event) => {
          if (event.target.value.includes(',')) {
            onChange(addChips(values, event.target.value, max))
            setText('')
          } else setText(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          commit()
        }}
        onBlur={commit}
      />
      {hint && <p className="mt-1.5 text-[12px] text-tertiary">{hint}</p>}
    </div>
  )
}
