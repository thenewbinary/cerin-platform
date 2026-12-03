// Brand colors and fonts as the board draws them: readable ink on any brand
// color, and whether this computer can show the brand's fonts.

import { normalizeHex } from './brandKit.ts'

const INK = { light: '#FFFFFF', dark: '#111113', black: '#000000' } as const

/** WCAG relative luminance of a #rrggbb color. */
function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255

    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }

  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

/** WCAG contrast ratio between two #rrggbb colors, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)

  return (hi + 0.05) / (lo + 0.05)
}

/**
 * White or near-black, whichever reads better on this color. On mid-grays where
 * neither reaches WCAG AA (4.5:1), white or pure black, one of which always clears sqrt(21) ≈ 4.58:1.
 */
export function inkOn(hex: string): string {
  const ink = contrastRatio(hex, INK.light) >= contrastRatio(hex, INK.dark) ? INK.light : INK.dark

  if (contrastRatio(hex, ink) >= 4.5) return ink

  return contrastRatio(hex, INK.light) >= contrastRatio(hex, INK.black) ? INK.light : INK.black
}

/** The brand color as #RRGGBB, or the fallback when it is unset or not a color. */
export function brandHex(value: string, fallback: string): string {
  return (normalizeHex(value) ?? fallback).toUpperCase()
}

/** A foreground for this background: the wanted color when it meets WCAG AA for body text, else ink. */
export function legibleOn(background: string, wanted: string | null): string {
  return wanted && contrastRatio(background, wanted) >= 4.5 ? wanted : inkOn(background)
}

/** A font name as a CSS family list, quoted so names with spaces or quotes stay one family. */
export const family = (font: string) =>
  font.trim() ? `${JSON.stringify(font.trim())}, system-ui` : undefined

const installed = new Map<string, boolean | undefined>()

/** Whether this computer can draw the font; unknown when there is no canvas to measure with. */
export function isInstalled(font: string): boolean | undefined {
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

/** An http(s) image address, as safeHref allows, or null so a typed `javascript:` never reaches an `src`. */
export const imageUrl = (url: string | undefined) => {
  const value = url?.trim() ?? ''

  return /^https?:\/\//i.test(value) ? value : null
}
