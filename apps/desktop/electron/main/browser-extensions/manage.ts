// Installing, loading, updating and removing a profile's extensions, each step
// that adds access or deletes data asked first.
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { BrowserWindow } from 'electron'

import { showAppDialog } from '../../app-dialog.ts'
import { browserRuntimeForSession } from '../browser-profiles/runtime.ts'

import { logError } from './log.ts'
import {
  checkInstalled,
  compareVersions,
  downloadExtension,
  installedVersions,
  isExtensionId,
  latestVersion,
  pruneVersions,
  writeExtension,
} from './store.ts'
import { addedAccess, extensionName, installWarnings } from './warnings.ts'

import type { ExtensionManifest } from './warnings.ts'
import type { BrowserProfileRuntime } from '../browser-profiles/runtime.ts'

export type ProfileExtensionState = {
  failed: Map<string, { name: string; error: string }>
  pinned: Set<string>
  declinedUpdates: Set<string>
  installing: Set<string>
}

const states = new Map<string, ProfileExtensionState>()

function state(profileId: string): ProfileExtensionState {
  let found = states.get(profileId)

  if (!found) {
    found = {
      failed: new Map(),
      pinned: new Set(),
      declinedUpdates: new Set(),
      installing: new Set(),
    }
    states.set(profileId, found)
  }

  return found
}

export function extensionState(profileId: string): ProfileExtensionState {
  return state(profileId)
}

export function clearBrowserExtensionState(profileId: string): void {
  states.delete(profileId)
}

const pinsFile = (runtime: BrowserProfileRuntime) => path.join(runtime.extensionRoot, 'pinned.json')

/** Tells trusted app windows about a profile change, never an extension or browser guest. */
export function notifyChanged(profileId: string) {
  for (const { webContents } of BrowserWindow.getAllWindows()) {
    if (webContents.isDestroyed() || browserRuntimeForSession(webContents.session)) continue
    webContents.send('browser-extensions:changed', { profileId })
  }
}

/** A question from the main process, so no page or renderer can answer it. */
export function confirm(title: string, message: string, lines: string[], confirmLabel: string) {
  return showAppDialog(
    BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null,
    {
      title,
      message,
      detail: lines.map((line) => (line.endsWith(':') ? line : `• ${line}`)).join('\n'),
      confirmLabel,
    },
  )
}

export async function setPinned(runtime: BrowserProfileRuntime, id: string, pin: boolean) {
  const profile = state(runtime.profile.id)

  if (pin) profile.pinned.add(id)
  else profile.pinned.delete(id)
  await writeFile(pinsFile(runtime), JSON.stringify([...profile.pinned])).catch(() => {
    // Pins are a preference; the toolbar still shows the change until restart.
  })
  notifyChanged(runtime.profile.id)
}

async function installedName(runtime: BrowserProfileRuntime, id: string, version: string) {
  try {
    const record = JSON.parse(
      await readFile(path.join(runtime.extensionRoot, id, `${version}.json`), 'utf8'),
    ) as { manifest: string }
    const manifest = JSON.parse(
      Buffer.from(record.manifest, 'base64').toString('utf8'),
    ) as ExtensionManifest

    return manifest.name ?? id
  } catch {
    return id
  }
}

/** Loads the newest version of each extension in this profile that passes its check. */
export async function loadInstalled(runtime: BrowserProfileRuntime) {
  const profile = state(runtime.profile.id)
  const saved = await readFile(pinsFile(runtime), 'utf8')
    .then((text) => (JSON.parse(text) as unknown[]).filter(isExtensionId))
    .catch((): string[] => [])

  for (const id of saved) profile.pinned.add(id)
  for (const [id, versions] of await installedVersions(runtime.extensionRoot)) {
    let error = ''

    for (const version of versions) {
      try {
        await runtime.session.extensions.loadExtension(
          await checkInstalled(runtime.extensionRoot, id, version),
        )
        await pruneVersions(runtime.extensionRoot, id, version)
        error = ''
        break
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught)
      }
    }
    if (error) {
      logError(`${id} not loaded:`, error)
      profile.failed.set(id, {
        name: await installedName(runtime, id, versions[0]),
        error,
      })
    }
  }
  notifyChanged(runtime.profile.id)
}

/** Asks with Chrome's warnings, then installs and loads the Web Store's latest version. */
export async function install(runtime: BrowserProfileRuntime, id: string): Promise<boolean> {
  const profile = state(runtime.profile.id)

  if (runtime.session.extensions.getExtension(id)) return true
  if (profile.installing.has(id)) return false
  profile.installing.add(id)
  try {
    const download = await downloadExtension(id)
    const allowed = await confirm(
      'Add extension',
      `Add "${extensionName(download.manifest, download.files)}"?`,
      ['It can:', ...installWarnings(download.manifest)],
      'Add extension',
    )

    if (!allowed) return false
    await pruneVersions(runtime.extensionRoot, id)
    profile.failed.delete(id)
    await writeExtension(runtime.extensionRoot, download)
    await runtime.session.extensions.loadExtension(
      await checkInstalled(runtime.extensionRoot, id, download.version),
    )
    notifyChanged(runtime.profile.id)

    return true
  } finally {
    profile.installing.delete(id)
  }
}

export async function remove(runtime: BrowserProfileRuntime, id: string): Promise<boolean> {
  const profile = state(runtime.profile.id)
  const extensions = runtime.session.extensions
  const name = extensions.getExtension(id)?.name ?? profile.failed.get(id)?.name ?? id
  const allowed = await confirm(
    'Remove extension',
    `Remove "${name}"?`,
    ['The extension and its data in the Cerin browser are deleted.'],
    'Remove',
  )

  if (!allowed) return false
  if (extensions.getExtension(id)) extensions.removeExtension(id)
  profile.failed.delete(id)
  await pruneVersions(runtime.extensionRoot, id)
  await setPinned(runtime, id, false)

  return true
}

/**
 * Downloads newer versions. One that reaches further waits for a yes; on no the
 * current version stays. A new version loads at the next launch, never under a
 * running extension.
 */
export async function checkForUpdates(runtime: BrowserProfileRuntime) {
  const profile = state(runtime.profile.id)

  for (const extension of runtime.session.extensions.getAllExtensions()) {
    try {
      const latest = await latestVersion(extension.id, extension.version)

      if (!latest || compareVersions(latest, extension.version) <= 0) continue
      const declined = `${extension.id}@${latest}`

      if (profile.declinedUpdates.has(declined)) continue
      const download = await downloadExtension(extension.id)

      if (compareVersions(download.version, extension.version) <= 0) continue
      const added = addedAccess(extension.manifest as ExtensionManifest, download.manifest)
      const allowed =
        added.length === 0 ||
        (await confirm(
          'Extension update',
          `"${extension.name}" wants more access`,
          ['The update can also:', ...added],
          'Update',
        ))

      if (allowed) await writeExtension(runtime.extensionRoot, download)
      else profile.declinedUpdates.add(declined)
    } catch (error) {
      logError(`update of ${extension.id} failed:`, error)
    }
  }
}
