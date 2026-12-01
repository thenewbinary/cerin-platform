import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import type { appWindowOwner as AppWindowOwner } from './app-window-owner.ts'
import type { IpcMainInvokeEvent } from 'electron'

let owner: typeof AppWindowOwner
const appWindow = {}
const mainFrame = { url: 'app://./index.html' }

before(async () => {
  process.env.VITE_DEV_SERVER_URL = ''
  mock.module('electron', {
    namedExports: {
      BrowserWindow: {
        fromWebContents: (contents: { allowed?: boolean }) =>
          contents.allowed === false ? null : appWindow,
      },
    },
  })
  ;({ appWindowOwner: owner } = await import('./app-window-owner.ts'))
})

function event(
  overrides: {
    type?: string
    frame?: { url: string } | null
    allowed?: boolean
  } = {},
) {
  const actualSender = {
    allowed: overrides.allowed ?? true,
    getType: () => overrides.type ?? 'window',
    mainFrame,
  }

  return {
    sender: actualSender,
    senderFrame: overrides.frame === undefined ? mainFrame : overrides.frame,
  } as unknown as IpcMainInvokeEvent
}

test('the top frame of the exact packaged app document is the owner', () => {
  assert.doesNotThrow(() => owner(event()))
})

test('webviews, extension pages, agent windows, workers, subframes and DevTools are refused', () => {
  for (const value of [
    event({ type: 'webview' }),
    event({ type: 'backgroundPage' }),
    event({ frame: { url: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/popup.html' } }),
    event({ frame: { url: 'app://./agent.html' } }),
    event({ frame: { url: 'app://./index.html' } }),
    event({ frame: null }),
  ])
    assert.throws(() => owner(value), /Only the desktop app/u)
})

test('an unbound window is rejected', () => {
  const value = {
    sender: { allowed: false, getType: () => 'window', mainFrame },
    senderFrame: mainFrame,
  } as unknown as IpcMainInvokeEvent

  assert.throws(() => owner(value), /Only the desktop app/u)
})
