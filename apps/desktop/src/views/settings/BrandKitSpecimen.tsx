import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'

import { LIMITS } from './brandKit'
import { BrandKitCard, Segments } from './BrandKitFields'
import { Field } from './shared'
import { inputClasses } from './styles'

import type { BrandKitDraft } from './brandKit'

type Props = {
  draft: BrandKitDraft
  update: (patch: Partial<BrandKitDraft>) => void
}

type Surface = 'light' | 'dark'

// The specimen is a print proof: its paper stays the same whatever the app theme is.
const SURFACES: Record<Surface, { paper: string; ink: string; muted: string }> = {
  light: { paper: '#FFFFFF', ink: '#111113', muted: '#5C5C66' },
  dark: { paper: '#111113', ink: '#F5F5F7', muted: '#A1A1AA' },
}

/** A font name as a CSS family list, quoted so names with spaces or quotes stay one family. */
const family = (font: string) =>
  font.trim() ? `${JSON.stringify(font.trim())}, system-ui` : undefined

const installed = new Map<string, boolean | undefined>()

/** Whether this computer can draw the font; unknown when there is no canvas to measure with. */
function isInstalled(font: string): boolean | undefined {
  const name = font.trim()

  if (!name) return undefined
  if (!installed.has(name)) installed.set(name, measure(name))

  return installed.get(name)
}

/** A missing font falls back to the generic family after it, so it measures the same as that family alone. */
function measure(name: string): boolean | undefined {
  try {
    const context = document.createElement('canvas').getContext('2d')

    if (!context) return undefined
    const width = (fonts: string) => {
      context.font = `32px ${fonts}`

      return context.measureText('mmmmmmmmmmlli1WQ@').width
    }
    const quoted = JSON.stringify(name)

    return ['monospace', 'serif'].some((f) => width(`${quoted}, ${f}`) !== width(f))
  } catch {
    return undefined
  }
}

/** The heading and body fonts set in the company's own words, on a light or dark proof. */
export function BrandKitSpecimen({ draft, update }: Props) {
  const [surface, setSurface] = useState<Surface>('light')
  const colors = SURFACES[surface]
  const missing = [draft.headingFont, draft.bodyFont].filter(
    (font, index, all) => isInstalled(font) === false && all.indexOf(font) === index,
  )

  return (
    <BrandKitCard
      title={t('Typography')}
      description={t('Your heading and body fonts, set in your own words.')}
      className="min-h-[340px] border-line-control bg-surface-raised"
      actions={
        <Segments
          label={t('Specimen background')}
          value={surface}
          options={[
            { value: 'light', label: t('Light') },
            { value: 'dark', label: t('Dark') },
          ]}
          onChange={setSurface}
        />
      }
    >
      <div className="grid gap-3 @md:grid-cols-2">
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
      <div
        aria-label={t('Brand preview')}
        className="flex flex-1 flex-col justify-center gap-4 rounded-xl px-6 py-8 ring-1 ring-inset ring-line-control transition-colors duration-[120ms] motion-reduce:transition-none"
        style={{ backgroundColor: colors.paper, color: colors.ink }}
      >
        <p
          className="line-clamp-2 break-words text-[44px] font-semibold leading-[48px] tracking-[-0.01em] @lg:text-[48px] @lg:leading-[52px]"
          style={{ fontFamily: family(draft.headingFont) }}
        >
          {draft.companyName.trim() || t('Your company')}
        </p>
        <div
          className="max-w-[48ch] space-y-2 text-[16px] leading-[25px]"
          style={{ fontFamily: family(draft.bodyFont), color: colors.muted }}
        >
          <p style={{ color: colors.ink }}>
            {draft.tagline.trim() || t('A tagline your audience remembers.')}
          </p>
          {draft.overview.trim() && <p className="line-clamp-3">{draft.overview.trim()}</p>}
        </div>
      </div>
      {missing.length > 0 && (
        <p className="flex items-start gap-1.5 text-[12px] text-status-warning">
          <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
          {t('Not installed on this computer: {fonts}. The preview uses a fallback font.', {
            fonts: missing.map((font) => font.trim()).join(', '),
          })}
        </p>
      )}
      <dl className="grid gap-x-6 gap-y-1 border-t border-line-control pt-3 font-mono text-[11.5px] tabular-nums text-tertiary @md:grid-cols-2">
        <SpecRow role={t('Heading font')} font={draft.headingFont} metrics="600 · 48/52px · −1%" />
        <SpecRow role={t('Body font')} font={draft.bodyFont} metrics="400 · 16/25px · 0" />
      </dl>
    </BrandKitCard>
  )
}

function SpecRow({ role, font, metrics }: { role: string; font: string; metrics: string }) {
  return (
    <div className="flex min-w-0 flex-wrap gap-x-5 gap-y-1">
      <dt className="shrink-0 text-secondary">{role}</dt>
      <dd className="flex min-w-0 gap-2">
        <span className="truncate" title={font.trim() || 'system-ui'}>
          {font.trim() || 'system-ui'}
        </span>
        <span className="shrink-0 whitespace-nowrap">· {metrics}</span>
      </dd>
    </div>
  )
}
