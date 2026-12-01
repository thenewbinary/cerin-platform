import { BrowserWindow } from 'electron'

import type { IpcMainInvokeEvent } from 'electron'

/**
 * Returns the sender only for the top frame of a real Cerin app window.
 *
 * The expected URL is the same contract used to start the app: the Vite document
 * in development, or the packaged app document. Webviews, extension pages and
 * workers, hidden agent windows, subframes and DevTools all fail this check.
 */
export function appWindowOwner(event: IpcMainInvokeEvent) {
  const contents = event.sender
  const expected = new URL(process.env.VITE_DEV_SERVER_URL || 'app://./index.html')
  const frame = event.senderFrame
  const actual = frame ? new URL(frame.url) : null

  if (
    contents.getType() !== 'window' ||
    !BrowserWindow.fromWebContents(contents) ||
    frame !== contents.mainFrame ||
    actual?.protocol !== expected.protocol ||
    actual.host !== expected.host ||
    (actual.protocol === 'app:' && actual.pathname !== expected.pathname)
  ) {
    throw new Error('Only the desktop app can use this operation.')
  }

  return contents
}
