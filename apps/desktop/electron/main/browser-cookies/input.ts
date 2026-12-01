import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import path from 'node:path'

import { BrowserWindow, dialog } from 'electron'

import { parseCookieJson, parseNetscapeCookies } from './file.ts'
import { CookieImportError, MAX_COOKIE_FILE_BYTES } from './types.ts'

import type { WebContents } from 'electron'

export type SelectedCookieFile = {
  name: string
  bytes: Uint8Array
}

function sourceError(error: unknown): CookieImportError {
  const code = (error as NodeJS.ErrnoException).code

  if (code === 'EACCES' || code === 'EPERM')
    return new CookieImportError('source-permission-denied')
  if (code === 'ENOENT') return new CookieImportError('source-unavailable')

  return new CookieImportError('source-unsupported')
}

/** Reads only the regular file the person selected, through a no-follow descriptor. */
export async function readSelectedRegularFile(file: string): Promise<SelectedCookieFile> {
  const info = await lstat(file).catch((error: unknown) => {
    throw sourceError(error)
  })

  if (info.isSymbolicLink() || !info.isFile()) throw new CookieImportError('source-unsupported')
  if (info.size > MAX_COOKIE_FILE_BYTES) throw new CookieImportError('source-too-large')
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW).catch(
    (error: unknown) => {
      throw sourceError(error)
    },
  )

  try {
    const opened = await handle.stat()

    if (!opened.isFile()) throw new CookieImportError('source-unsupported')
    if (opened.size > MAX_COOKIE_FILE_BYTES) throw new CookieImportError('source-too-large')
    const bytes = await handle.readFile()

    if (bytes.byteLength > MAX_COOKIE_FILE_BYTES) throw new CookieImportError('source-too-large')

    return { name: path.basename(file), bytes: new Uint8Array(bytes) }
  } finally {
    await handle.close()
  }
}

export async function chooseCookieFile(
  sender: WebContents,
  kind: 'binary' | 'text',
): Promise<SelectedCookieFile | null> {
  const window = BrowserWindow.fromWebContents(sender)

  if (!window) throw new CookieImportError('not-authorized')
  const result = await dialog.showOpenDialog(window, {
    properties: ['openFile'],
    filters:
      kind === 'binary'
        ? [{ name: 'Safari cookies', extensions: ['binarycookies'] }]
        : [
            { name: 'Cookie files', extensions: ['txt', 'json'] },
            { name: 'All files', extensions: ['*'] },
          ],
  })

  if (result.canceled || !result.filePaths[0]) return null

  return readSelectedRegularFile(result.filePaths[0])
}

export function parseSelectedTextCookies(file: SelectedCookieFile) {
  const extension = path.extname(file.name).toLowerCase()

  if (extension === '.json') return parseCookieJson(file.bytes)
  if (extension === '.txt') return parseNetscapeCookies(file.bytes)

  throw new CookieImportError('source-unsupported')
}
