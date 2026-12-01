// Dock browser helpers for the browser-profile steps, driven through the renderer's <webview>
// element: Playwright over CDP does not attach to webviews.
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import { UUID, PEN } from './browser-profile-fixture.ts'
import { until } from './processes.ts'

import type { ProfileRun, View } from './browser-profile-fixture.ts'
import type { Locator, Page } from 'playwright-core'

export const webviews = (scope: Page | Locator) =>
  scope.locator('webview').filter({ visible: true })
export const toolbar = (page: Page) =>
  page
    .locator('form')
    .filter({ has: page.getByRole('textbox', { name: 'Search or enter URL' }) })
    .filter({ visible: true })
    .first()
/** The tab showing `/id?tab=<key>`, by path: a tab opened from New tab is labelled with its URL. */
export function browserTab(page: Page, fixture: string, key: string) {
  const url = encodeURIComponent(`${fixture}/id?tab=${key}`)

  return page.locator(`button[data-page-path$="/browser?url=${url}"]`).first()
}

/** Selects a tab by its icon: in a narrow strip, the hover star covers the tab's centre. */
export const selectTab = (tab: Locator) => tab.click({ position: { x: 14, y: 15 } })

export async function inPage<T>(page: Page | Locator, script: string): Promise<T> {
  return (await webviews(page)
    .first()
    .evaluate((view, code) => (view as unknown as View).executeJavaScript(code), script)) as T
}

export async function catalog(page: Page) {
  const answer = (await page.evaluate(() =>
    (window as unknown as { api: { browserProfiles(): Promise<unknown> } }).api.browserProfiles(),
  )) as { ok: boolean; value: { id: string; name: string; partition: string; state: string }[] }

  must(answer.ok, `the profile catalog to load, got ${JSON.stringify(answer)}`)

  return answer.value
}

/** Waits for the visible webview to show `url` in `partition`'s session. */
export async function showing(scope: Page | Locator, url: string, partition?: string) {
  const where = partition ? ' in ' + partition : ''

  await until(`the page ${url}${where}`, async () => {
    const view = webviews(scope).first()
    const [current, attribute, ready] = await view.evaluate(async (element) => {
      const tag = element as unknown as View

      return [
        tag.getURL(),
        element.getAttribute('partition'),
        await tag.executeJavaScript('document.readyState'),
      ]
    })

    return current === url && ready === 'complete' && (!partition || attribute === partition)
  })
}

export type Identity = { cookie: string; who: string | null }
export const IDENTITY =
  'JSON.stringify({ cookie: document.cookie, who: localStorage.getItem("who") })'

export async function identity(scope: Page | Locator): Promise<Identity> {
  return JSON.parse(await inPage<string>(scope, IDENTITY)) as Identity
}

export async function setIdentity(scope: Page | Locator, who: string) {
  await inPage(
    scope,
    `document.cookie = "who=${who}; max-age=86400; path=/"; localStorage.setItem("who", "${who}")`,
  )
}

export async function expectIdentity(scope: Page | Locator, who: string | null, note: string) {
  const seen = await identity(scope)
  const cookie = who ? `who=${who}` : ''

  must(
    seen.who === who &&
      seen.cookie
        .split('; ')
        .filter((part) => part.startsWith('who='))
        .join('') === cookie,
    `${note}: identity ${String(who)}, got ${JSON.stringify(seen)}`,
  )
}

/** The workspace panel's New tab button, opening the panel first when Home has it closed. */
export async function newTab(page: Page, scope: Page | Locator = page) {
  const openPanel = scope
    .getByRole('button', { name: 'Open workspace panel' })
    .filter({ visible: true })

  if (await openPanel.count()) await openPanel.first().click()
  await scope.getByRole('button', { name: 'New tab' }).filter({ visible: true }).last().click()
  const search = page
    .getByRole('combobox', { name: 'Search destinations and browsing history' })
    .filter({ visible: true })

  await search.waitFor()

  return search
}

/** A new tab, then an address typed in its New tab page. */
export async function openTab(page: Page, url: string, scope: Page | Locator = page) {
  const search = await newTab(page, scope)

  await search.fill(url)
  await page.getByRole('option').filter({ visible: true }).first().waitFor()
  await search.press('Enter')
  await showing(scope, url)
}

export async function moreMenu(page: Page) {
  await toolbar(page).getByRole('button', { name: 'More browser options' }).click()
  await page.getByRole('menu').filter({ visible: true }).first().waitFor()
}

/** Closes the open menu. Esc reaches the menu only while it has focus, so Esc again until it is gone. */
export async function closeMenu(page: Page) {
  const menus = page.getByRole('menu').filter({ visible: true })

  await until(
    'the menu to close',
    async () => {
      if ((await menus.count()) > 0) {
        await menus.first().focus()
        await page.keyboard.press('Escape')
      }

      return (await menus.count()) === 0
    },
    10_000,
  )
}

export async function createProfile(
  page: Page,
  name: string,
): Promise<{ id: string; partition: string }> {
  await moreMenu(page)
  await page.getByRole('menuitem', { name: 'Profile', exact: true }).click()
  await page.getByRole('menuitem', { name: 'New profile' }).click()
  await page.getByRole('textbox', { name: 'Profile name' }).fill(name)
  await page.getByRole('button', { name: 'Create profile' }).click()
  await page.getByRole('dialog').filter({ hasText: 'New profile' }).waitFor({ state: 'hidden' })
  const created = (await catalog(page)).find((profile) => profile.name === name)

  must(
    !!created && UUID.test(created.id),
    `${name} to have a canonical id, got ${JSON.stringify(created)}`,
  )

  return created
}

export async function switchTo(page: Page, name: string) {
  await toolbar(page)
    .getByRole('button', { name: /^Profile: .*Open the profile menu\.$/ })
    .click()
  await page.getByRole('menuitemradio', { name: new RegExp(`^${name}`) }).click()
}

export async function workspaceStorage(page: Page) {
  const entries = (await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith('cerin.workspace.'))
      .map((key) => [key, localStorage.getItem(key) ?? '']),
  )) as [string, string][]
  const find = (prefix: string) => entries.find(([key]) => key.startsWith(`${prefix}@`))

  return {
    v2: find('cerin.workspace.tabs.bySession.v2'),
    envelope: find('cerin.workspace.browserProfileTabs.v1'),
  }
}

/** Decodes a PNG in the renderer: its size, how many pixels are the pen's, and how many the target's red. */
export async function pngStats(page: Page, png: Buffer) {
  return page.evaluate(
    async ([base64, pen]) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const context = canvas.getContext('2d')!

      context.drawImage(bitmap, 0, 0)
      const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data
      const near = (i: number, rgb: number[]) =>
        rgb.every((value, c) => Math.abs(data[i + c] - value) <= 14)
      let penPixels = 0
      let red = 0

      for (let i = 0; i < data.length; i += 4) {
        if (near(i, pen)) penPixels += 1
        if (near(i, [220, 30, 30])) red += 1
      }

      return {
        width: bitmap.width,
        height: bitmap.height,
        pen: penPixels,
        red,
        total: data.length / 4,
      }
    },
    [png.toString('base64'), PEN] as const,
  )
}

export const dataUrlBytes = (url: string) => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')

export async function previewImage(page: Page): Promise<Buffer> {
  const src = await page.getByRole('dialog').locator('img').first().getAttribute('src')

  must(!!src, 'the preview to show an image')
  if (src.startsWith('data:')) return dataUrlBytes(src)
  const url = await page.evaluate(async (blobUrl) => {
    const blob = await (await fetch(blobUrl)).blob()

    return new Promise<string>((done) => {
      const reader = new FileReader()

      reader.onload = () => done(String(reader.result))
      reader.readAsDataURL(blob)
    })
  }, src)

  return dataUrlBytes(url)
}

export async function drawStroke(page: Page, from: [number, number], to: [number, number]) {
  const canvas = page.getByRole('dialog').locator('canvas').first()

  // The canvas is hidden until the screenshot decodes, and the dialog ignores the pointer while it
  // scales in: a trial click waits until the canvas is shown, still and the one the pointer reaches.
  await canvas.click({ trial: true, position: { x: from[0], y: from[1] } })
  const box = await canvas.boundingBox()

  must(!!box, 'the drawing canvas to be on screen')
  await page.mouse.move(box.x + from[0], box.y + from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + (from[0] + to[0]) / 2, box.y + (from[1] + to[1]) / 2, { steps: 5 })
  await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 5 })
  await page.mouse.up()
}

export async function canvasPen(page: Page): Promise<number> {
  const url = await page
    .getByRole('dialog')
    .locator('canvas')
    .first()
    .evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL('image/png'))

  return (await pngStats(page, dataUrlBytes(url))).pen
}

export function newestScreenshot(userData: string): string | undefined {
  const folder = join(userData, 'pasted-attachments')
  const files = existsSync(folder)
    ? readdirSync(folder).filter((file) => file.endsWith('.png'))
    : []

  return files
    .map((file) => join(folder, file))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
}

export const toast = (page: Page, text: string) => page.getByText(text, { exact: true }).first()

export async function chooseImportFile(run: ProfileRun, file: string | null) {
  const { page } = run

  await run.main!(`globalThis.__e2e.files = ${JSON.stringify(file ? [file] : [])}`)
  await page.getByRole('button', { name: 'Choose file' }).click()
}

export async function openImport(page: Page) {
  await moreMenu(page)
  await page.getByRole('menuitem', { name: 'Import cookies' }).click()
  await page.getByRole('combobox', { name: 'Import from' }).click()
  await page.getByRole('option', { name: 'A cookie file' }).click()
}

export const receipt = (page: Page) => page.getByRole('dialog').getByRole('status').first()
