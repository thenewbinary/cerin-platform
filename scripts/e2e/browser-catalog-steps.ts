// A damaged profile catalog on disk: the app must fail closed, then recover once it is put back.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import { mainInspector } from './browser-profile-fixture.ts'
import {
  webviews,
  browserTab,
  selectTab,
  showing,
  expectIdentity,
} from './browser-profile-helpers.ts'
import { reopenDock } from './browser-restart-steps.ts'
import { artifacts, logPath, until } from './processes.ts'

import type { ProfileStep } from './browser-profile-fixture.ts'

/** What the main process of an app that opened no window has: windows, pages, and Dock handlers. */
type Windowless = { windows: number; urls: string[]; activate: number }

export const catalogSteps: ProfileStep[] = [
  {
    name: 'a malformed profile catalog record fails closed: no tab opens in another identity and the file is not rewritten',
    run: async (run) => {
      const { fixture, ids, userData, notes } = run
      const file = join(userData, 'browser-profiles', 'profiles.v1.json')
      const saved = readFileSync(file, 'utf8')
      const damaged = JSON.parse(saved) as { profiles: Record<string, unknown>[] }

      // A record whose id is not a UUID, as a native profile's name would be.
      damaged.profiles.push({ ...damaged.profiles[0], id: 'work', name: 'E2E malformed' })
      const text = JSON.stringify(damaged)
      const bootstrap = () =>
        readFileSync(logPath('desktop'), 'utf8')
          .split('\n')
          .filter((line) => line.includes('[bootstrap]'))
      const before = bootstrap().length
      let seen: Windowless | undefined
      // The app may refuse to start its windows; while restart waits for one, main is asked what it has.
      const restarted = run
        .restart(() => writeFileSync(file, text))
        .then(
          () => true,
          (error: unknown) => {
            notes.push(`malformed catalog: no window (${String(error).split('\n')[0]})`)

            return false
          },
        )

      let settled = false

      void restarted.finally(() => {
        settled = true
      })
      await until(
        'the app to start or to log why it did not',
        async () => settled || bootstrap().length > before,
        180_000,
      )
      if (bootstrap().length > before) {
        const main = await mainInspector(logPath('desktop'))

        seen = (await main?.(
          `(() => { const { app, BrowserWindow, webContents } = require('electron'); return { windows: BrowserWindow.getAllWindows().length, urls: webContents.getAllWebContents().map((contents) => contents.getURL()), activate: app.listenerCount('activate') } })()`,
        )) as Windowless | undefined
      }
      const opened = await restarted

      must(readFileSync(file, 'utf8') === text, 'the malformed catalog to be left as it was')
      if (opened) {
        // A window that does open must not show any profile tab's page.
        for (const key of ['a', 'default']) {
          await selectTab(browserTab(run.page, fixture, key))
          await run.page
            .getByRole('alert')
            .filter({ hasText: 'Browser profiles are unavailable' })
            .waitFor()
          must((await webviews(run.page).count()) === 0, `no page to open for ${key}`)
        }
        await run.page.screenshot({ path: join(artifacts, 'catalog-malformed.png') })
      } else {
        const logged = bootstrap().slice(before)

        must(
          logged.some((line) => line.includes('catalog-corrupt')),
          `main to log the corrupt catalog, got ${JSON.stringify(logged)}`,
        )
        must(!!seen, 'the windowless main process to answer its inspector')
        must(
          seen!.windows === 0 && !seen!.urls.some((url) => url.startsWith(fixture)),
          `no window and no page from any tab, got ${JSON.stringify(seen)}`,
        )
        writeFileSync(
          join(artifacts, 'catalog-malformed.json'),
          JSON.stringify({ bootstrap: logged, main: seen }, null, 2),
        )
        notes.push(
          `malformed catalog: main logged ${JSON.stringify(logged)}; windows ${String(seen!.windows)}, pages ${JSON.stringify(seen!.urls)}, Dock activate handlers ${String(seen!.activate)}`,
        )
      }
      // Recovery: the saved catalog put back, every profile tab opens in its own identity again.
      await run.restart(() => writeFileSync(file, saved))
      await reopenDock(run, 'catalog restored')
      await selectTab(browserTab(run.page, fixture, 'a'))
      await showing(run.page, `${fixture}/id?tab=a`, ids.aPartition)
      await expectIdentity(run.page, 'a', 'A once the catalog is restored')
      await selectTab(browserTab(run.page, fixture, 'default'))
      await expectIdentity(run.page, 'default', 'Default once the catalog is restored')
    },
  },
]
