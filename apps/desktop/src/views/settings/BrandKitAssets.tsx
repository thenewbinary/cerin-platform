import { ImageOff } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'

import { LIMITS } from './brandKit'
import { BrandKitCard, Segments } from './BrandKitFields'
import { Field } from './shared'
import { inputClasses } from './styles'

import type { BrandKitDraft } from './brandKit'
import type { CSSProperties } from 'react'

type Props = {
  draft: BrandKitDraft
  update: (patch: Partial<BrandKitDraft>) => void
}

type Backdrop = 'white' | 'charcoal' | 'transparent'

// Artwork is shown as supplied, on a backdrop the viewer picks; the app theme never recolors it.
const BACKDROPS: Record<Backdrop, CSSProperties> = {
  white: { backgroundColor: '#FFFFFF' },
  charcoal: { backgroundColor: '#1F1F22' },
  transparent: {
    backgroundColor: '#FFFFFF',
    backgroundImage: 'repeating-conic-gradient(#E4E4E7 0 25%, #FFFFFF 0 50%)',
    backgroundSize: '16px 16px',
  },
}

type Asset = { key: string; url: string; role: string; alt: string }

const https = (url: string | undefined) => {
  const value = url?.trim() ?? ''

  return /^https?:\/\//i.test(value) ? value : null
}

/** The last path segment of an image URL, and its format from the extension. */
function describeUrl(url: string) {
  try {
    const name = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '')
    const format = /\.([a-z0-9]{2,5})$/i.exec(name)?.[1]?.toUpperCase()

    return { name: name || new URL(url).hostname, format }
  } catch {
    return { name: url, format: undefined }
  }
}

/** The logo and product images as a contact sheet: equal tiles on shared hairlines. */
export function BrandKitAssets({ draft, update }: Props) {
  const [backdrop, setBackdrop] = useState<Backdrop>('white')
  const company = draft.companyName.trim() || t('Company')
  const logo = https(draft.logoUrl)
  const assets: Asset[] = [
    ...(logo
      ? [
          {
            key: 'logo',
            url: logo,
            role: t('Primary logo'),
            alt: t('{name} logo', { name: company }),
          },
        ]
      : []),
    ...draft.products.flatMap((product) => {
      const url = https(product.imageUrl)

      return url ? [{ key: product.id, url, role: product.name, alt: product.name }] : []
    }),
  ]
  // Empty cells close the last row, so the hairlines never end in a gap.
  const tiles = assets.length + (logo ? 0 : 1)
  const [twoUp, threeUp] = [(2 - (tiles % 2)) % 2, (3 - (tiles % 3)) % 3]

  return (
    <BrandKitCard
      title={t('Logo & assets')}
      description={t('Your logo and product images, shown exactly as supplied.')}
      actions={
        <Segments
          label={t('Preview background')}
          value={backdrop}
          options={[
            { value: 'white', label: t('White') },
            { value: 'charcoal', label: t('Charcoal') },
            { value: 'transparent', label: t('Transparent') },
          ]}
          onChange={setBackdrop}
        />
      }
    >
      <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line-control bg-line-control @lg:grid-cols-3">
        {!logo && (
          <li className="flex flex-col bg-surface-sunken">
            <div className="flex h-36 flex-col items-center justify-center gap-2 text-tertiary">
              <ImageOff className="size-6" aria-hidden />
              <span className="text-[12px]">{t('No logo')}</span>
            </div>
            <div className="h-11 border-t border-line-control" />
          </li>
        )}
        {assets.map((asset) => (
          <AssetTile key={`${asset.key}:${asset.url}`} asset={asset} backdrop={backdrop} />
        ))}
        {Array.from({ length: Math.max(twoUp, threeUp) }, (_, index) => (
          <li
            key={index}
            aria-hidden
            className={`bg-surface ${index < twoUp ? 'block' : 'hidden'} ${index < threeUp ? '@lg:block' : '@lg:hidden'}`}
          />
        ))}
      </ul>
      <Field label={t('Logo URL')}>
        <input
          value={draft.logoUrl}
          maxLength={LIMITS.url}
          placeholder="https://example.com/logo.svg"
          spellCheck={false}
          className={inputClasses}
          onChange={(event) => update({ logoUrl: event.target.value })}
        />
      </Field>
    </BrandKitCard>
  )
}

function AssetTile({ asset, backdrop }: { asset: Asset; backdrop: Backdrop }) {
  const [state, setState] = useState<'loading' | 'failed' | { width: number; height: number }>(
    'loading',
  )
  const { name, format } = describeUrl(asset.url)
  const size =
    typeof state === 'object' ? `${String(state.width)}×${String(state.height)}` : undefined

  return (
    <li className="flex min-w-0 flex-col bg-surface">
      <div
        className="flex h-36 items-center justify-center p-6 transition-colors duration-[120ms] motion-reduce:transition-none"
        style={BACKDROPS[backdrop]}
      >
        {state === 'failed' ? (
          <ImageOff className="size-6 text-[#A1A1AA]" aria-label={t('Image')} />
        ) : (
          <img
            src={asset.url}
            alt={asset.alt}
            className="max-h-full max-w-full object-contain"
            onLoad={(event) =>
              setState({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
              })
            }
            onError={() => setState('failed')}
          />
        )}
      </div>
      <div className="flex h-11 min-w-0 flex-col justify-center border-t border-line-control px-3">
        <p className="truncate text-[12px] font-medium text-main" title={name}>
          {asset.role}
        </p>
        <p className="truncate font-mono text-[11px] tabular-nums text-tertiary" title={asset.url}>
          {[name, format, size].filter(Boolean).join(' · ')}
        </p>
      </div>
    </li>
  )
}
