import { ArrowRight, ImageOff } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'

import { Tile } from './BrandBoard'
import { Segments } from './BrandKitFields'
import { brandHex, family, imageUrl, legibleOn } from './brandType'

import type { BrandSection } from './BrandBoard'
import type { BrandKitDraft } from './brandKit'
import type { CSSProperties } from 'react'

type TileProps = { draft: BrandKitDraft; onEdit: (section: BrandSection) => void }

type Backdrop = 'white' | 'charcoal' | 'grid'

// Artwork is shown as supplied, on a backdrop the viewer picks; the app theme never recolors it.
const BLUEPRINT = {
  backgroundImage:
    'linear-gradient(to right, rgb(17 17 19 / 0.07) 1px, transparent 1px), linear-gradient(to bottom, rgb(17 17 19 / 0.07) 1px, transparent 1px)',
  backgroundSize: '24px 24px',
}
const BACKDROPS: Record<Backdrop, CSSProperties> = {
  white: { backgroundColor: '#FFFFFF', color: '#111113' },
  charcoal: { backgroundColor: '#1F1F22', color: '#FFFFFF' },
  grid: { backgroundColor: '#F7F7F8', color: '#111113', ...BLUEPRINT },
}

/** The logo on a construction sheet, with the product images in a strip below it. */
export function LogoTile({ draft, onEdit }: TileProps) {
  const [backdrop, setBackdrop] = useState<Backdrop>('grid')
  const [failed, setFailed] = useState<string | null>(null)
  const logo = imageUrl(draft.logoUrl)
  const products = draft.products.flatMap((p) => {
    const url = imageUrl(p.imageUrl)

    return url ? [{ id: p.id, name: p.name, url }] : []
  })

  return (
    <Tile
      label={t('Edit logo')}
      onEdit={() => onEdit('logo')}
      className="col-span-12 flex min-h-[300px] flex-col lg:col-span-6"
      style={BACKDROPS[backdrop]}
    >
      <div className="pointer-events-auto absolute left-4 top-4 rounded-md bg-surface-raised shadow-sm">
        <Segments
          label={t('Preview background')}
          value={backdrop}
          options={[
            { value: 'white', label: t('White') },
            { value: 'charcoal', label: t('Charcoal') },
            { value: 'grid', label: t('Grid') },
          ]}
          onChange={setBackdrop}
        />
      </div>
      <div className="relative mx-auto my-auto flex h-36 w-[min(70%,320px)] items-center justify-center pt-10">
        {(['left-0 top-10', 'right-0 top-10', 'bottom-0 left-0', 'bottom-0 right-0'] as const).map(
          (corner) => (
            <span
              key={corner}
              aria-hidden
              className={`absolute ${corner} -m-1.5 text-[13px] leading-none opacity-40`}
            >
              +
            </span>
          ),
        )}
        {logo && failed !== logo ? (
          <img
            src={logo}
            alt={t('{name} logo', { name: draft.companyName.trim() || t('Company') })}
            className="max-h-full max-w-full object-contain"
            onError={() => setFailed(logo)}
          />
        ) : (
          <span className="flex flex-col items-center gap-2 text-[12px]">
            <ImageOff className="size-6" aria-hidden />
            {t('No logo')}
          </span>
        )}
      </div>
      {products.length > 0 && (
        <ul className="flex gap-2 overflow-hidden border-t border-current/10 px-4 py-3">
          {products.slice(0, 6).map((p) => (
            <li
              key={p.id}
              title={p.name}
              className="size-12 shrink-0 overflow-hidden rounded-md bg-white ring-1 ring-black/10"
            >
              <img src={p.url} alt={p.name} className="size-full object-cover" />
            </li>
          ))}
        </ul>
      )}
    </Tile>
  )
}

/** How the brand sounds, set as a manifesto: tone, what to say and what never to say. */
export function VoiceTile({ draft, onEdit }: TileProps) {
  const accent = brandHex(draft.colors.accent, '')

  return (
    <Tile
      label={t('Edit voice')}
      onEdit={() => onEdit('voice')}
      className="col-span-12 min-h-[300px] bg-surface lg:col-span-6"
    >
      <div
        className="flex flex-1 flex-col px-7 pb-6 pt-5"
        style={{ fontFamily: family(draft.bodyFont) }}
      >
        <span
          aria-hidden
          className="-mb-6 select-none text-[96px] font-semibold leading-none text-tertiary"
          style={accent ? { color: legibleOn('#18181B', accent) } : undefined}
        >
          “
        </span>
        {draft.toneOfVoice.length > 0 ? (
          <ul className="space-y-0.5">
            {draft.toneOfVoice.map((tone) => (
              <li key={tone} className="text-[26px] font-semibold leading-tight text-main">
                {tone}.
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[15px] text-tertiary">{t('Add the tone Bots write in.')}</p>
        )}
        <dl className="mt-auto space-y-2 pt-6 text-[13px]">
          <div className="flex gap-3 border-t border-line-control/70 pt-3">
            <dt className="w-20 shrink-0 text-[11px] font-medium uppercase tracking-[0.08em] text-tertiary">
              {t('Say this')}
            </dt>
            <dd className="text-main">{draft.doSay.join(' · ') || '—'}</dd>
          </div>
          <div className="flex gap-3 border-t border-line-control/70 pt-3">
            <dt className="w-20 shrink-0 text-[11px] font-medium uppercase tracking-[0.08em] text-tertiary">
              {t('Never say')}
            </dt>
            <dd className="text-tertiary">
              {draft.neverSay.length > 0
                ? draft.neverSay.map((phrase, index) => (
                    <span key={phrase}>
                      {index > 0 && ' · '}
                      <s className="decoration-1">{phrase}</s>
                    </span>
                  ))
                : '—'}
            </dd>
          </div>
        </dl>
      </div>
    </Tile>
  )
}

/** One line on what the Bots know about the business, and the way to the full context. */
export function ContextStrip({ draft, onManage }: { draft: BrandKitDraft; onManage: () => void }) {
  const [products, channels, competitors] = [
    draft.products.length,
    draft.socialHandles.length,
    draft.competitors.length,
  ]
  const parts = [
    products === 1 ? t('1 product') : t('{count} products', { count: products }),
    channels === 1 ? t('1 channel') : t('{count} channels', { count: channels }),
    competitors === 1
      ? t('1 competitor tracked')
      : t('{count} competitors tracked', { count: competitors }),
    ...(draft.audience.trim()
      ? [t('Target: {audience}', { audience: draft.audience.trim() })]
      : []),
  ]

  return (
    <div className="col-span-12 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line-control/70 pt-4 text-[12.5px] text-tertiary">
      <p className="min-w-0 flex-1 truncate">{parts.join(' · ')}</p>
      <button
        type="button"
        onClick={onManage}
        className="flex items-center gap-1 rounded font-medium text-secondary outline-none hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus"
      >
        {t('Manage business context')} <ArrowRight className="size-3.5" aria-hidden />
      </button>
    </div>
  )
}
