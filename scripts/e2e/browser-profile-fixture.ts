// The browser-profile run's shared shape, its local fixture site, and the Electron main
// process inspector that stands in for the native file picker and Finder reveal.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'

import { until, within } from './processes.ts'

import type { Identity } from './browser-profile-helpers.ts'
import type { Desktop } from './desktop.ts'
import type { Stack } from './stack.ts'
import type { Page } from 'playwright-core'

export type ProfileRun = {
  page: Page
  stack: Stack
  desktop: Desktop
  /** Quits the app and starts it again on the same profile, running `whileStopped` in between. */
  restart: (whileStopped?: () => void) => Promise<void>
  fixture: string
  /** Lets a held /slow request answer. */
  releaseSlow: () => void
  /** Runs JavaScript in the Electron main process; null when its inspector could not be reached. */
  main: ((expression: string) => Promise<unknown>) | null
  userData: string
  ids: Record<string, string>
  notes: string[]
}

export type ProfileStep = { name: string; run: (run: ProfileRun) => Promise<void> }

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const PEN = [217, 119, 87] // #d97757
// The element Grab is pointed at, in CSS pixels on a page with no margin.
export const TARGET = { x: 40, y: 60, width: 200, height: 120 }

export type View = { getURL(): string; executeJavaScript(code: string): Promise<unknown> }

/** A local page per tab, an element to grab, and a page that loads until released. */
export async function startFixture(): Promise<{ url: string; releaseSlow: () => void }> {
  const held: (() => void)[] = []
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://fixture')

    if (url.pathname === '/slow') {
      held.push(() => response.end('<title>Slow page</title><h1>Slow</h1>'))
      response.writeHead(200, { 'Content-Type': 'text/html' })

      return
    }
    response.writeHead(200, { 'Content-Type': 'text/html' })
    if (url.pathname === '/grab') {
      const { x, y, width, height } = TARGET

      response.end(
        `<title>Grab page</title><body style="margin:0;background:#fff">` +
          `<div id="target" style="position:absolute;left:${x}px;top:${y}px;width:${width}px;` +
          `height:${height}px;background:rgb(220,30,30)"></div></body>`,
      )

      return
    }
    response.end(`<title>Page ${url.searchParams.get('tab') ?? ''}</title><h1>Identity</h1>`)
  })

  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening))
  const { port } = server.address() as { port: number }

  return {
    url: `http://127.0.0.1:${String(port)}`,
    releaseSlow: () => held.splice(0).forEach((end) => end()),
  }
}

type Evaluate = NonNullable<ProfileRun['main']>

/** Runs expressions in the inspected Node process behind `url`. */
async function inspect(url: string): Promise<{ evaluate: Evaluate; close: () => void }> {
  const socket = new WebSocket(url)
  const replies = new Map<number, (value: unknown) => void>()
  let id = 0

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data)) as { id?: number; result?: unknown }

    if (message.id !== undefined) replies.get(message.id)?.(message.result)
  })
  await within(
    'an inspector to connect',
    10_000,
    new Promise((open) => socket.addEventListener('open', open, { once: true })),
  )
  const evaluate: Evaluate = async (expression) => {
    if (socket.readyState !== WebSocket.OPEN) throw new Error('the inspector closed')
    const result = (await within(
      `the inspected process to evaluate ${expression.slice(0, 60)}`,
      20_000,
      new Promise<unknown>((done) => {
        replies.set(++id, done)
        socket.send(
          JSON.stringify({
            id,
            method: 'Runtime.evaluate',
            params: {
              expression,
              includeCommandLineAPI: true,
              awaitPromise: true,
              returnByValue: true,
            },
          }),
        )
      }),
    )) as {
      result?: { value?: unknown }
      exceptionDetails?: { text: string; exception?: { description?: string } }
    }

    if (result.exceptionDetails)
      throw new Error(
        result.exceptionDetails.exception?.description ?? result.exceptionDetails.text,
      )

    return result.result?.value
  }

  return { evaluate, close: () => socket.close() }
}

/** Electron main's inspector: every --inspect target, Vite's too, is asked if it is the browser process. */
export async function mainInspector(log: string): Promise<ProfileRun['main']> {
  const ports = [
    ...readFileSync(log, 'utf8').matchAll(/Debugger listening on ws:\/\/127\.0\.0\.1:(\d+)\//g),
  ]

  for (const [, port] of ports.reverse()) {
    const targets = (await fetch(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(5_000),
    })
      .then((response) => response.json())
      .catch(() => [])) as { webSocketDebuggerUrl: string }[]

    for (const target of targets) {
      const opened = await inspect(target.webSocketDebuggerUrl).catch(() => null)
      const kind = await opened?.evaluate('process.type').catch(() => null)

      if (kind === 'browser') return opened!.evaluate
      opened?.close()
    }
  }

  return null
}

/** The picker hands over the queued paths; Finder reveal only records what it was asked to show. */
const STUB_MAIN = `(() => {
  const { dialog, shell } = require('electron')
  const e2e = (globalThis.__e2e = { files: [], revealed: [], hold: null })
  dialog.showOpenDialog = async () => {
    if (e2e.hold) await e2e.hold
    const file = e2e.files.shift()
    return file ? { canceled: false, filePaths: [file] } : { canceled: true, filePaths: [] }
  }
  shell.showItemInFolder = (path) => { e2e.revealed.push(path) }
  return 'stubbed'
})()`

export const stubMain = (run: ProfileRun) => run.main?.(STUB_MAIN)
