import { X } from 'lucide-react'
import { useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { addChips, normalizeHex } from './brandKit'
import { inputClasses } from './styles'

import type { ReactNode } from 'react'

/** One titled block of the Brand Kit page. */
export function BrandKitCard({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <section className="rounded-xl border border-line-control bg-surface p-5">
      <h2 className="text-[15px] font-semibold text-main">{title}</h2>
      {description && <p className="mt-1 text-[12.5px] text-tertiary">{description}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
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

/** A brand color: a swatch that opens the system picker, beside its hex value. */
export function ColorField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const hex = normalizeHex(value)

  return (
    <div>
      <span className="mb-1.5 block text-[12.5px] font-medium text-secondary">{label}</span>
      <div className="flex items-center gap-2">
        <label
          className="relative size-10 shrink-0 cursor-pointer overflow-hidden rounded-md border border-line-control bg-surface-sunken"
          style={hex ? { backgroundColor: hex } : undefined}
        >
          <input
            type="color"
            aria-label={t('Pick the {label} color', { label })}
            value={hex ?? '#000000'}
            onChange={(event) => onChange(event.target.value)}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </label>
        <input
          value={value}
          placeholder="#1a1a1a"
          spellCheck={false}
          aria-label={t('{label} hex value', { label })}
          className={`${inputClasses} font-mono tabular-nums`}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => {
            if (hex && hex !== value) onChange(hex)
          }}
        />
      </div>
    </div>
  )
}
