import fsSync from 'node:fs'
import path from 'node:path'

import { app } from 'electron'

import { isDev } from './env.ts'

// The Cerin mark on a navy (A, the bundled icon), light (B) or dark (C) tile.
export const APP_ICONS = ['A', 'B', 'C']

const file = () => path.join(app.getPath('userData'), 'app-icon.json')

export function readAppIcon(): string {
  try {
    const { icon } = JSON.parse(fsSync.readFileSync(file(), 'utf8')) as { icon?: unknown }

    if (typeof icon === 'string' && APP_ICONS.includes(icon)) return icon
  } catch {
    // No choice saved yet.
  }

  return 'A'
}

/** Shows the icon on the running Dock tile. Finder keeps the bundled icon. */
export function applyAppIcon(icon: string) {
  if (process.platform !== 'darwin') return
  // electron-builder packs public/ into dist/; dev serves it from public/.
  app.dock?.setIcon(
    path.join(app.getAppPath(), app.isPackaged ? 'dist' : 'public', 'app-icons', `${icon}.png`),
  )
}

/** Shows the number of unread Bots, unread Tasks and open Inbox items on the Dock tile. */
export function setDockBadge(count: unknown) {
  if (process.platform !== 'darwin') return
  // A dev build keeps its instance label while nothing is unread.
  const idle = process.env.ATLAS_WT_BADGE || (isDev ? process.env.ATLAS_DEV_SUFFIX : '')

  app.dock?.setBadge(
    Number.isSafeInteger(count) && Number(count) > 0 ? String(count) : (idle ?? ''),
  )
}

export function setAppIcon(icon: string) {
  if (!APP_ICONS.includes(icon)) throw new Error(`Invalid app icon: ${icon}`)
  fsSync.writeFileSync(file(), JSON.stringify({ icon }), 'utf8')
  applyAppIcon(icon)
}
