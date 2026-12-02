import { ImageOff } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'

import { LIMITS, normalizeHex } from './brandKit'
import { BrandKitCard, ColorField } from './BrandKitFields'
import { Field } from './shared'
import { inputClasses } from './styles'

import type { BrandKitDraft, ColorRole } from './brandKit'

type Props = {
  draft: BrandKitDraft
  update: (patch: Partial<BrandKitDraft>) => void
}

const COLOR_LABELS: Record<ColorRole, string> = {
  primary: t('Primary'),
  secondary: t('Secondary'),
  accent: t('Accent'),
}

/** A font name as a CSS family list, quoted so names with spaces or quotes stay one family. */
const family = (font: string) =>
  font.trim() ? `${JSON.stringify(font.trim())}, system-ui` : undefined

/** Colors, fonts and logo, with a live sample of how they read together. */
export function BrandKitVisuals({ draft, update }: Props) {
  const setColor = (role: ColorRole, value: string) =>
    update({ colors: { ...draft.colors, [role]: value } })

  return (
    <BrandKitCard
      title={t('Brand kit')}
      description={t('What your Bots use when they design posts, pages and decks for you.')}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        {(Object.keys(COLOR_LABELS) as ColorRole[]).map((role) => (
          <ColorField
            key={role}
            label={COLOR_LABELS[role]}
            value={draft.colors[role]}
            onChange={(value) => setColor(role, value)}
          />
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Heading font')}>
          <input
            value={draft.headingFont}
            maxLength={LIMITS.font}
            placeholder="Inter Display"
            className={inputClasses}
            onChange={(event) => update({ headingFont: event.target.value })}
          />
        </Field>
        <Field label={t('Body font')}>
          <input
            value={draft.bodyFont}
            maxLength={LIMITS.font}
            placeholder="Inter"
            className={inputClasses}
            onChange={(event) => update({ bodyFont: event.target.value })}
          />
        </Field>
      </div>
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
      <BrandPreview draft={draft} />
    </BrandKitCard>
  )
}

/**
 * A sample of the brand. The name stays in the theme's text color, since a brand color
 * can vanish on a dark card; the colors show as outlined swatches and a top stripe.
 */
function BrandPreview({ draft }: { draft: BrandKitDraft }) {
  const swatches = (Object.keys(COLOR_LABELS) as ColorRole[]).flatMap((role) => {
    const hex = normalizeHex(draft.colors[role])

    return hex ? [{ role, hex }] : []
  })

  return (
    <div
      aria-label={t('Brand preview')}
      className="overflow-hidden rounded-lg border border-line-control bg-surface-sunken"
    >
      {swatches[0] && (
        <div aria-hidden className="h-1" style={{ backgroundColor: swatches[0].hex }} />
      )}
      <div className="flex items-start gap-4 p-4">
        <LogoPreview url={draft.logoUrl} name={draft.companyName} />
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-[18px] font-semibold text-main"
            style={{ fontFamily: family(draft.headingFont) }}
          >
            {draft.companyName.trim() || t('Your company')}
          </p>
          <p
            className="mt-1 line-clamp-2 text-[13px] text-secondary"
            style={{ fontFamily: family(draft.bodyFont) }}
          >
            {draft.tagline.trim() || t('A tagline your audience remembers.')}
          </p>
          {swatches.length > 0 && (
            <ul className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              {swatches.map(({ role, hex }) => (
                <li key={role} title={COLOR_LABELS[role]} className="flex items-center gap-1.5">
                  <span
                    className="size-5 rounded-md ring-1 ring-inset ring-line-focus/40"
                    style={{ backgroundColor: hex }}
                  />
                  <span className="font-mono text-[11px] text-tertiary">{hex}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

/** The logo, or a quiet placeholder while the URL is empty, not https, or fails to load. */
function LogoPreview({ url, name }: { url: string; name: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  const src = /^https?:\/\//i.test(url.trim()) ? url.trim() : null

  return (
    <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line-control bg-surface">
      {src && failed !== src ? (
        <img
          src={src}
          alt={t('{name} logo', { name: name.trim() || t('Company') })}
          className="max-h-full max-w-full object-contain p-1.5"
          onError={() => setFailed(src)}
        />
      ) : (
        <ImageOff className="size-5 text-tertiary" aria-label={t('No logo')} />
      )}
    </div>
  )
}
