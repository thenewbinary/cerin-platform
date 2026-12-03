import clsx from 'clsx'
import { Check, Copy, Pencil } from 'lucide-react'
import { useEffect, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { Segments } from './BrandKitFields'
import { brandHex, family, inkOn, isInstalled, legibleOn } from './brandType'

import type { BrandKitDraft, ColorRole } from './brandKit'
import type { CSSProperties, ReactNode } from 'react'

export type BrandSection = 'identity' | 'colors' | 'typography' | 'logo' | 'voice'

type TileProps = { draft: BrandKitDraft; onEdit: (section: BrandSection) => void }

/**
 * One board tile. The whole tile is a button that opens the inspector at its
 * section; the few controls inside it sit above that button.
 */
export function Tile({
  label,
  onEdit,
  className,
  style,
  children,
}: {
  label: string
  onEdit: () => void
  className?: string
  style?: CSSProperties
  children: ReactNode
}) {
  return (
    <section
      className={clsx(
        'group relative overflow-hidden rounded-2xl ring-1 ring-line-control/70 transition-[transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0',
        className,
      )}
      style={style}
    >
      <button
        type="button"
        aria-label={label}
        onClick={onEdit}
        className="absolute inset-0 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute right-3 top-3 z-20 flex size-7 items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
      >
        <Pencil className="size-3.5" />
      </span>
      <div className="pointer-events-none relative z-10 flex h-full flex-col">{children}</div>
    </section>
  )
}

type Proof = 'light' | 'dark'

/** The name, tagline and body copy set in the brand's own fonts and colors. */
export function TypeTile({ draft, onEdit }: TileProps) {
  const [proof, setProof] = useState<Proof>('light')
  const primary = brandHex(draft.colors.primary, '#111113')
  const secondary = brandHex(draft.colors.secondary, '#FFFFFF')
  const paper = proof === 'light' ? secondary : '#111113'
  const ink = legibleOn(paper, proof === 'light' ? primary : secondary)
  const fonts = [
    { role: t('Display'), font: draft.headingFont, weight: 600 },
    { role: t('Body'), font: draft.bodyFont, weight: 400 },
  ]

  return (
    <Tile
      label={t('Edit typography')}
      onEdit={() => onEdit('typography')}
      className="col-span-12 min-h-[340px] lg:col-span-7"
      style={{ backgroundColor: paper, color: ink }}
    >
      <div className="pointer-events-auto absolute left-4 top-4 rounded-md bg-surface-raised shadow-sm">
        <Segments
          label={t('Specimen background')}
          value={proof}
          options={[
            { value: 'light', label: t('Light') },
            { value: 'dark', label: t('Dark') },
          ]}
          onChange={setProof}
        />
      </div>
      <span
        aria-hidden
        className="absolute -right-2 -top-6 select-none text-[180px] font-semibold leading-none opacity-[0.07]"
        style={{ fontFamily: family(draft.headingFont) }}
      >
        Aa
      </span>
      <div className="mt-auto px-7 pb-6 pt-20">
        <p
          className="line-clamp-2 break-words text-[48px] font-semibold leading-[1.05] tracking-[-0.015em]"
          style={{ fontFamily: family(draft.headingFont) }}
        >
          {draft.companyName.trim() || t('Your company')}
        </p>
        <div
          className="mt-4 max-w-[52ch] space-y-1.5"
          style={{ fontFamily: family(draft.bodyFont) }}
        >
          <p className="text-[17px] leading-snug">
            {draft.tagline.trim() || t('A tagline your audience remembers.')}
          </p>
          {draft.overview.trim() && (
            <p className="line-clamp-2 text-[14px] leading-relaxed">{draft.overview.trim()}</p>
          )}
        </div>
        <dl className="mt-6 flex flex-wrap gap-x-6 gap-y-1 border-t border-current/15 pt-3 font-mono text-[11px] uppercase tracking-[0.04em]">
          {fonts.map(({ role, font, weight }) => (
            <div key={role} className="flex items-center gap-1.5">
              <dt>{role} ·</dt>
              <dd className="normal-case">
                {font.trim() || 'system-ui'} {weight}
              </dd>
              {isInstalled(font) === false && (
                <span
                  title={t('Not installed on this computer, so the preview uses a fallback font.')}
                  className="pointer-events-auto rounded-full border border-current/25 px-1.5 text-[10px] normal-case"
                >
                  {t('fallback')}
                </span>
              )}
            </div>
          ))}
        </dl>
      </div>
    </Tile>
  )
}

const ROLE_LABELS: Record<ColorRole, () => string> = {
  primary: () => t('Primary'),
  secondary: () => t('Secondary'),
  accent: () => t('Accent'),
}

/** The three brand colors full-bleed: primary on top, the other two below it. */
export function PaletteTile({ draft, onEdit }: TileProps) {
  return (
    <Tile
      label={t('Edit colors')}
      onEdit={() => onEdit('colors')}
      className="col-span-12 flex min-h-[300px] flex-col lg:col-span-5"
    >
      <Chip role="primary" value={draft.colors.primary} className="basis-[58%]" />
      <div className="grid basis-[42%] grid-cols-2 divide-x divide-black/10">
        <Chip role="secondary" value={draft.colors.secondary} />
        <Chip role="accent" value={draft.colors.accent} />
      </div>
    </Tile>
  )
}

function Chip({ role, value, className }: { role: ColorRole; value: string; className?: string }) {
  const hex = brandHex(value, '')
  const ink = hex ? inkOn(hex) : undefined
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1200)

    return () => clearTimeout(timer)
  }, [copied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(hex)
      setCopied(true)
    } catch {
      toast.error(t('Couldn’t copy the color'))
    }
  }

  return (
    <div
      className={clsx(
        'flex min-h-0 flex-1 flex-col justify-between p-4',
        !hex && 'bg-surface-sunken text-tertiary',
        className,
      )}
      style={hex ? { backgroundColor: hex, color: ink } : undefined}
    >
      <span className="text-[12px] font-medium">{ROLE_LABELS[role]()}</span>
      <span className="flex items-center gap-1.5">
        <span className="font-mono text-[13px] font-medium uppercase tabular-nums">
          {hex || t('Not set')}
        </span>
        {hex && (
          <button
            type="button"
            aria-label={copied ? t('Copied') : t('Copy {label}', { label: ROLE_LABELS[role]() })}
            onClick={(event) => {
              event.stopPropagation()
              void copy()
            }}
            className="pointer-events-auto flex size-6 items-center justify-center rounded opacity-70 outline-none hover:opacity-100 focus-visible:ring-2 focus-visible:ring-current"
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          </button>
        )}
      </span>
    </div>
  )
}
