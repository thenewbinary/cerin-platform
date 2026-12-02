import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { LIMITS, normalizeHex } from './brandKit'
import { BrandKitCard } from './BrandKitFields'

import type { BrandKitDraft, ColorRole } from './brandKit'

type Props = {
  draft: BrandKitDraft
  update: (patch: Partial<BrandKitDraft>) => void
}

const ROLES: { role: ColorRole; label: string; height: string }[] = [
  { role: 'primary', label: t('Primary'), height: 'h-28' },
  { role: 'secondary', label: t('Secondary'), height: 'h-[72px]' },
  { role: 'accent', label: t('Accent'), height: 'h-[72px]' },
]

/** The brand colors as large exact swatches: primary across the top, the others below it. */
export function BrandKitPalette({ draft, update }: Props) {
  const [primary, ...supporting] = ROLES.map(({ role, label, height }) => (
    <Swatch
      key={role}
      label={label}
      height={height}
      value={draft.colors[role]}
      onChange={(value) => update({ colors: { ...draft.colors, [role]: value } })}
    />
  ))

  return (
    <BrandKitCard
      title={t('Color palette')}
      description={t('Exact colors, the same in light and dark.')}
      className="border-line-control bg-surface-raised"
    >
      {primary}
      <div className="grid grid-cols-2 gap-2">{supporting}</div>
    </BrandKitCard>
  )
}

function Swatch({
  label,
  height,
  value,
  onChange,
}: {
  label: string
  height: string
  value: string
  onChange: (value: string) => void
}) {
  const hex = normalizeHex(value)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1200)

    return () => clearTimeout(timer)
  }, [copied])

  const copy = async () => {
    if (!hex) return
    try {
      await navigator.clipboard.writeText(hex)
      setCopied(true)
    } catch {
      toast.error(t('Couldn’t copy the color'))
    }
  }

  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-line-control">
      {/* The color itself is the picker; it keeps its exact value in either theme. */}
      <label
        className={`relative block cursor-pointer ${height} ${hex ? '' : 'bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgb(127_127_127/0.18)_6px_7px)]'} shadow-[inset_0_-1px_0_rgb(0_0_0/0.08)] focus-within:ring-2 focus-within:ring-inset focus-within:ring-line-focus`}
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
      <div className="flex h-10 items-center gap-1 bg-surface-sheet pl-2.5 pr-1">
        <span className="shrink-0 text-[12px] font-medium text-secondary">{label}</span>
        <input
          value={value}
          maxLength={LIMITS.color}
          placeholder="#1a1a1a"
          spellCheck={false}
          aria-label={t('{label} hex value', { label })}
          className="h-7 min-w-0 flex-1 rounded border border-transparent bg-surface-sheet px-1.5 text-right font-mono text-[12px] uppercase tabular-nums text-main outline-none transition-colors duration-[120ms] motion-reduce:transition-none placeholder:normal-case placeholder:text-tertiary hover:border-line-control focus:border-line-focus"
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => {
            if (hex && hex !== value) onChange(hex)
          }}
        />
        <IconButton
          size="sm"
          label={copied ? t('Copied') : t('Copy {label}', { label })}
          icon={copied ? <Check className="text-status-success" /> : <Copy />}
          disabled={!hex}
          onClick={() => void copy()}
        />
      </div>
    </div>
  )
}
