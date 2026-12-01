// Grab and Draw on a dock browser page: the captured element, Undo, Clear, discard, and the
// composited PNG copied, saved, revealed and attached to a draft.
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import { TARGET } from './browser-profile-fixture.ts'
import {
  webviews,
  toolbar,
  inPage,
  showing,
  moreMenu,
  pngStats,
  dataUrlBytes,
  previewImage,
  drawStroke,
  canvasPen,
  newestScreenshot,
  toast,
} from './browser-profile-helpers.ts'
import { artifacts, until } from './processes.ts'

import type { ProfileStep } from './browser-profile-fixture.ts'

export const screenshotSteps: ProfileStep[] = [
  {
    name: 'Grab captures exactly the clicked element; Esc and a new document cancel picking',
    run: async ({ page, fixture, notes }) => {
      const url = `${fixture}/grab`
      const status = page
        .getByRole('status')
        .filter({ hasText: 'Click an element on the page to capture it.' })
      // Toasts are dialogs too, so only the capture preview counts.
      const captured = page
        .getByRole('dialog')
        .filter({ hasText: 'Captured. Choose what to do with it.' })
      const startGrab = async () => {
        await moreMenu(page)
        await page.getByRole('menuitem', { name: 'Grab page element' }).click()
        await status.waitFor()
      }
      const clickTarget = async () => {
        const box = await webviews(page).first().boundingBox()

        must(!!box, 'the page to be on screen')
        await page.mouse.click(
          box.x + TARGET.x + TARGET.width / 2,
          box.y + TARGET.y + TARGET.height / 2,
        )
      }

      await toolbar(page).getByRole('textbox', { name: 'Search or enter URL' }).fill(url)
      await toolbar(page).getByRole('textbox', { name: 'Search or enter URL' }).press('Enter')
      await showing(page, url)
      // Esc cancels; nothing is captured.
      await startGrab()
      await page.keyboard.press('Escape')
      await status.waitFor({ state: 'hidden' })
      must((await captured.count()) === 0, 'Esc to capture nothing')
      // A new document ends picking, so a click on it captures nothing.
      await startGrab()
      await inPage(page, `location.href = ${JSON.stringify(url + '?next')}`)
      await showing(page, `${url}?next`)
      await status.waitFor({ state: 'hidden' })
      await clickTarget()
      await new Promise((settle) => setTimeout(settle, 1000))
      must((await captured.count()) === 0, 'a click after navigation to capture nothing')
      // Retry: the element alone, at the page's device scale.
      await startGrab()
      await clickTarget()
      await captured.waitFor()
      const scale = await webviews(page)
        .first()
        .evaluate(() => window.devicePixelRatio)
      const png = await previewImage(page)
      const stats = await pngStats(page, png)

      writeFileSync(join(artifacts, 'grab-crop.png'), png)
      notes.push(
        `grab crop ${String(stats.width)}x${String(stats.height)} at dpr ${String(scale)}; red ${String(stats.red)}/${String(stats.total)}`,
      )
      must(
        Math.abs(stats.width - TARGET.width * scale) <= scale &&
          Math.abs(stats.height - TARGET.height * scale) <= scale,
        `the crop to be the element's ${String(TARGET.width)}x${String(TARGET.height)} at x${String(scale)}, got ${String(stats.width)}x${String(stats.height)}`,
      )
      must(
        stats.red / stats.total > 0.97,
        `the crop to be the element's red only, got ${String(stats.red)}/${String(stats.total)}`,
      )
      await page.screenshot({ path: join(artifacts, 'grab-preview.png') })
      await page.getByRole('button', { name: 'Draw on it' }).click()
      const drawing = page.getByRole('dialog').filter({ hasText: 'Draw on screenshot' })

      // With no strokes, Esc closes it without asking; Esc reaches it only while it has focus.
      await drawing.waitFor()
      await drawing.focus()
      await page.keyboard.press('Escape')
      await drawing.waitFor({ state: 'hidden' })
    },
  },
  {
    name: 'Draw: leaving with strokes asks first; Keep drawing keeps them and Discard writes nothing',
    run: async ({ page, userData }) => {
      const before = newestScreenshot(userData)

      await moreMenu(page)
      await page.getByRole('menuitem', { name: 'Draw on screenshot' }).click()
      const dialog = page.getByRole('dialog').filter({ hasText: 'Draw on screenshot' })
      const confirm = page.getByRole('alertdialog', { name: 'Discard your drawing?' })

      await dialog.waitFor()
      await drawStroke(page, [30, 30], [160, 90])
      must((await canvasPen(page)) > 50, 'a stroke to be drawn')
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
      await confirm.waitFor()
      await confirm.getByRole('button', { name: 'Keep drawing' }).click()
      await confirm.waitFor({ state: 'hidden' })
      must((await canvasPen(page)) > 50, 'Keep drawing to keep the stroke')
      await page.keyboard.press('Escape')
      await confirm.waitFor()
      await confirm.getByRole('button', { name: 'Discard', exact: true }).click()
      await dialog.waitFor({ state: 'hidden' })
      must(newestScreenshot(userData) === before, 'Discard to write no screenshot')
    },
  },
  {
    name: 'Draw: Undo and Clear, then Copy, Save, Show in folder and Send carry the drawing',
    run: async (run) => {
      const { page, userData, notes } = run

      await moreMenu(page)
      await page.getByRole('menuitem', { name: 'Draw on screenshot' }).click()
      const dialog = page.getByRole('dialog').filter({ hasText: 'Draw on screenshot' })

      await dialog.waitFor()
      must(
        (await dialog.getByRole('button', { name: 'Pen' }).getAttribute('aria-pressed')) === 'true',
        'Pen pressed',
      )
      const undo = dialog.getByRole('button', { name: 'Undo last stroke' })
      const clear = dialog.getByRole('button', { name: 'Clear all drawing' })

      must(await undo.isDisabled(), 'Undo off with nothing drawn')
      await drawStroke(page, [30, 30], [160, 90])
      const one = await canvasPen(page)

      must(one > 50, `a stroke to draw in the pen colour, got ${String(one)} pixels`)
      await undo.click()
      must((await canvasPen(page)) === 0, 'Undo to remove the stroke')
      await drawStroke(page, [30, 30], [160, 90])
      await drawStroke(page, [40, 120], [200, 140])
      await clear.click()
      must((await canvasPen(page)) === 0, 'Clear to remove every stroke')
      await drawStroke(page, [30, 30], [160, 90])
      await page.screenshot({ path: join(artifacts, 'draw-dialog.png') })

      // Copy: the renderer's clipboard write is recorded instead of reaching the computer's clipboard.
      await page.evaluate(() => {
        Object.defineProperty(navigator.clipboard, 'write', {
          configurable: true,
          value: async (items: ClipboardItem[]) => {
            const blob = await items[0].getType('image/png')
            const reader = new FileReader()

            ;(window as unknown as { __copied: Promise<string> }).__copied = new Promise((done) => {
              reader.onload = () => done(String(reader.result))
            })
            reader.readAsDataURL(blob)
          },
        })
      })
      await dialog.getByRole('button', { name: 'Copy', exact: true }).click()
      await toast(page, 'Screenshot copied to the clipboard.').waitFor()
      const copied = await pngStats(
        page,
        dataUrlBytes(
          await page.evaluate(() => (window as unknown as { __copied: Promise<string> }).__copied),
        ),
      )

      must(copied.pen > 50, `the copied PNG to carry the drawing, got ${JSON.stringify(copied)}`)
      // Save: a PNG in the app's data, which is on the task root.
      const before = newestScreenshot(userData)

      await dialog.getByRole('button', { name: 'Save', exact: true }).click()
      await toast(page, 'Screenshot saved.').waitFor()
      const saved = newestScreenshot(userData)

      must(!!saved && saved !== before, 'a new saved screenshot')
      const savedStats = await pngStats(page, readFileSync(saved))

      must(
        savedStats.pen > 50,
        `the saved PNG to carry the drawing, got ${JSON.stringify(savedStats)}`,
      )
      notes.push(
        `saved ${saved} ${String(savedStats.width)}x${String(savedStats.height)} pen=${String(savedStats.pen)}; copied ${String(copied.width)}x${String(copied.height)} pen=${String(copied.pen)}`,
      )
      if (run.main) {
        await page.getByRole('button', { name: 'Show in folder' }).first().click()
        // The app names the file through its profile's symlink; `saved` is the resolved path.
        await until('Show in folder to name the saved file', async () => {
          const revealed = (await run.main!('globalThis.__e2e.revealed')) as string[]

          must(
            revealed.some((path) => existsSync(path) && realpathSync(path) === saved),
            `a revealed path to be ${saved}, got ${JSON.stringify(revealed)}`,
          )

          return true
        })
      } else notes.push('Show in folder: not clicked, the main process could not be stubbed')
      // Send: the drawing goes to the chat composer as a file.
      await dialog.getByRole('button', { name: 'Send to chat' }).click()
      await toast(page, 'Screenshot attached to the chat.').waitFor()
      const sent = newestScreenshot(userData)

      must(!!sent && sent !== saved, 'Send to write its own PNG')
      must((await pngStats(page, readFileSync(sent))).pen > 50, 'the sent PNG to carry the drawing')
      await page.screenshot({ path: join(artifacts, 'draw-sent.png') })
      notes.push(`sent ${sent}`)
    },
  },
]
