// Profiles across an app restart, in split panes, and the retained Extensions, tabs and hand-back.
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import {
  webviews,
  toolbar,
  closeMenu,
  browserTab,
  selectTab,
  catalog,
  showing,
  identity,
  expectIdentity,
  openTab,
  createProfile,
  setIdentity,
  workspaceStorage,
} from './browser-profile-helpers.ts'
import { artifacts, until } from './processes.ts'

import type { ProfileRun, ProfileStep, View } from './browser-profile-fixture.ts'
import type { Page } from 'playwright-core'

/** After a restart: notes what the window came back on, then opens the dock as a person would. */
export async function reopenDock(run: ProfileRun, label: string) {
  const { page, notes } = run
  const open = page.getByRole('button', { name: 'Open workspace panel', exact: true })
  const closed = (await open.count()) > 0
  const home = await page
    .getByRole('heading', { name: /^Good (morning|afternoon|evening)/ })
    .count()

  notes.push(
    `${label}: the window came back on ${home > 0 ? 'Home' : 'another view'} with the dock ${closed ? 'closed' : 'open'}`,
  )
  await page.screenshot({ path: join(artifacts, `${label.replaceAll(' ', '-')}-restored.png`) })
  if (closed) await open.click()
  await page.getByRole('button', { name: 'Close workspace panel', exact: true }).waitFor()
}

export const restartSteps: ProfileStep[] = [
  {
    name: 'restart: tabs reopen in their own profiles; a deleted or invalid profile is blocked, not Default',
    run: async (run) => {
      const { fixture, ids, notes } = run

      // D's tab outlives D, then the app restarts. Main refuses to delete a profile while a page
      // holds it, and a tab's page stays mounted, so the tab is closed, D deleted, and the saved
      // record put back as another window still holding the tab would leave it.
      await openTab(run.page, `${fixture}/id?tab=d`)
      const d = await createProfile(run.page, 'E2E D')

      await showing(run.page, `${fixture}/id?tab=d`, d.partition)
      await until('D’s tab to be saved', async () =>
        (await workspaceStorage(run.page)).envelope?.[1].includes(d.id),
      )
      const saved = (await workspaceStorage(run.page)).envelope!
      const tabD = browserTab(run.page, fixture, 'd')

      await tabD.click({ button: 'middle', position: { x: 14, y: 15 } })
      await until('D’s tab to close', async () => (await tabD.count()) === 0, 10_000)
      await until(
        'main to delete D once its page is gone',
        async () => {
          const answer = (await run.page.evaluate(
            (id) =>
              (
                window as unknown as {
                  api: { browserProfileDelete(id: string): Promise<unknown> }
                }
              ).api.browserProfileDelete(id),
            d.id,
          )) as { ok: boolean; error?: { code: string } }

          must(
            answer.ok || answer.error?.code === 'profile-in-use',
            `D to be deleted, got ${JSON.stringify(answer)}`,
          )

          return answer.ok
        },
        15_000,
      )
      must(
        !(await catalog(run.page)).some((profile) => profile.id === d.id),
        'D to be gone from the catalog',
      )
      await run.page.evaluate(([key, value]) => localStorage.setItem(key, value), saved)
      await run.restart()
      await reopenDock(run, 'restart')
      const { page } = run

      await selectTab(browserTab(page, fixture, 'd'))
      const blocked = page
        .getByRole('alert')
        .filter({ hasText: 'This tab’s profile is unavailable' })

      await blocked.waitFor()
      must((await webviews(page).count()) === 0, 'no page to open for the deleted profile')
      await page.screenshot({ path: join(artifacts, 'restart-deleted-profile.png') })
      await blocked.getByRole('button', { name: 'Close tab' }).click()
      await until(
        'D’s tab to close',
        async () => (await browserTab(page, fixture, 'd').count()) === 0,
        10_000,
      )

      // A cookie a page set lives in memory until the cookie store commits it, so a quit soon
      // after can lose it. A lost cookie fails this step once the rest has been checked, and is
      // written again so the steps after this one start from both identities.
      const lost: string[] = []
      const kept = async (key: string, cookie: string) => {
        const seen = await identity(page)

        must(seen.who === key, `${key}'s storage after restart, got ${JSON.stringify(seen)}`)
        if (seen.cookie.split('; ').includes(cookie)) return
        lost.push(`${key} ${JSON.stringify(seen)}`)
        await setIdentity(page, key)
      }

      for (const [key, partition] of [
        ['a', ids.aPartition],
        ['b', ids.bPartition],
      ] as const) {
        await selectTab(browserTab(page, fixture, key))
        await showing(page, `${fixture}/id?tab=${key}`, partition)
        await kept(key, `who=${key}`)
      }
      await selectTab(browserTab(page, fixture, 'a'))
      must(
        (await identity(page)).cookie.includes('imported_one='),
        'A kept its imported cookies across restart',
      )
      await selectTab(browserTab(page, fixture, 'default'))
      await kept('default', 'who=default')
      const { v2 } = await workspaceStorage(page)

      must(
        !!v2 && v2[1].includes('tab=default') && !v2[1].includes(ids.a),
        'v2 to still hold only Default after restart',
      )

      // An id main never made, such as a native profile's name, is blocked too.
      await page.evaluate(() => {
        const key = Object.keys(localStorage).find((name) =>
          name.startsWith('cerin.workspace.browserProfileTabs.v1@'),
        )!
        const envelope = JSON.parse(localStorage.getItem(key)!) as {
          buckets: Record<string, { tabs: { index: number; tab: Record<string, unknown> }[] }>
        }
        const bucket = Object.values(envelope.buckets)[0]
        const tab = structuredClone(bucket.tabs[0].tab)

        tab.browserProfileId = 'work'
        tab.title = 'Page invalid'
        tab.navHistory = (tab.navHistory as { browserUrl?: string }[]).map((entry) => ({
          ...entry,
          browserUrl: entry.browserUrl?.replace(/tab=\w+/, 'tab=invalid'),
        }))
        bucket.tabs.push({ index: 99, tab })
        localStorage.setItem(key, JSON.stringify(envelope))
      })
      await page.reload()
      const invalid = browserTab(page, fixture, 'invalid')

      if ((await invalid.count()) === 0) {
        notes.push(
          'invalid id "work": the reloaded window did not restore the tab (dropped, not opened in Default)',
        )
      } else {
        await selectTab(invalid)
        await page
          .getByRole('alert')
          .filter({ hasText: 'This tab’s profile is unavailable' })
          .waitFor()
        must((await webviews(page).count()) === 0, 'no page to open for the invalid id')
        notes.push('invalid id "work": the tab reopened blocked')
        await page.getByRole('alert').getByRole('button', { name: 'Close tab' }).click()
      }
      must(
        lost.length === 0,
        `cookies pages set to survive the app quitting, lost: ${lost.join('; ')}`,
      )
    },
  },
  {
    name: 'split: two panes show one page in two profiles side by side',
    run: async ({ page, fixture, ids, main }) => {
      await selectTab(browserTab(page, fixture, 'default'))
      await page.keyboard.press('Meta+d')
      const panes = page.locator('section[data-workspace-split-pane]')

      await until('two panes', async () => (await panes.count()) === 2, 10_000)
      const second = page.locator('section[data-workspace-split-pane][data-pane-active="true"]')
      const url = `${fixture}/id?tab=split`

      await openTab(page, url, second)
      await second.getByRole('button', { name: 'More browser options' }).click()
      await page.getByRole('menuitem', { name: 'Profile', exact: true }).click()
      await page.getByRole('menuitemradio', { name: /^E2E A/ }).click()
      await showing(second, url, ids.aPartition)
      await expectIdentity(second, 'a', 'the split pane in A')
      await page.screenshot({ path: join(artifacts, 'split-profiles.png') })
      const first = panes.filter({ hasNot: page.locator('[data-pane-active="true"]') }).first()

      await expectIdentity(first, 'default', 'the first pane in Default')
      // The new pane shows Home, whose header has no close button: ⌘W closes the pane from its page.
      // ⌘W is the File menu's Close Tab accelerator, which a synthesized key never reaches, so the
      // step clicks that menu item as the accelerator would.
      await second.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).click()
      must(!!main, 'the main process inspector, to use the File menu')
      await main(
        "require('electron').Menu.getApplicationMenu().items.flatMap((menu) => menu.submenu?.items ?? []).find((item) => item.accelerator === 'CommandOrControl+W').click(); 'clicked'",
      )
      await until('one pane', async () => (await panes.count()) === 1, 10_000)
    },
  },
  {
    name: 'retained: the Extensions menu, tab switching and closing still work',
    run: async ({ page, fixture }) => {
      await selectTab(browserTab(page, fixture, 'b'))
      await toolbar(page).getByRole('button', { name: 'Extensions' }).click()
      await page
        .getByRole('menuitem', { name: 'Find extensions in the Chrome Web Store' })
        .waitFor()
      await closeMenu(page)
      await page.keyboard.press('Meta+Shift+BracketLeft')
      await until(
        'the previous tab to show',
        async () =>
          !(
            await webviews(page)
              .first()
              .evaluate((view) => (view as unknown as View).getURL())
          ).endsWith('tab=b'),
        10_000,
      )
      await openTab(page, `${fixture}/id?tab=closing`)
      // A tab opened from New tab is labelled with its URL, and so is its close button.
      await page
        .getByRole('button', { name: `Close tab ${fixture}/id?tab=closing`, exact: true })
        .first()
        .click()
      await until(
        'the tab to close',
        async () => (await browserTab(page, fixture, 'closing').count()) === 0,
        10_000,
      )
    },
  },
]
