// Cookie file import into a profile, and a deleted profile's tabs failing closed.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import {
  browserTab,
  selectTab,
  inPage,
  showing,
  identity,
  openTab,
  moreMenu,
  createProfile,
  toast,
  chooseImportFile,
  openImport,
  receipt,
} from './browser-profile-helpers.ts'
import { artifacts, until } from './processes.ts'

import type { ProfileStep } from './browser-profile-fixture.ts'

export const cookieImportSteps: ProfileStep[] = [
  {
    name: 'cookie file import: a refused file, a retry with true counts, and a cancel that adds nothing',
    run: async (run) => {
      const { page, fixture, ids } = run

      must(!!run.main, 'the main process to be stubbed for the file picker')
      const folder = join(artifacts, 'cookie-files')
      const future = Math.floor(Date.now() / 1000) + 86_400 * 30
      const line = (name: string, expires: number) =>
        ['127.0.0.1', 'FALSE', '/', 'FALSE', String(expires), name, `${name}-value`].join('\t')

      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, 'refused.txt'), 'not a cookie line\n')
      writeFileSync(
        join(folder, 'cookies.txt'),
        [
          '# Netscape HTTP Cookie File',
          line('imported_one', future),
          line('imported_two', 0),
          line('expired', 1_000_000),
        ].join('\n'),
      )
      writeFileSync(join(folder, 'canceled.txt'), `${line('canceled_cookie', future)}\n`)
      await selectTab(browserTab(page, fixture, 'a'))
      await showing(page, `${fixture}/id?tab=a`, ids.aPartition)
      await openImport(page)
      must(
        (await page.getByRole('combobox', { name: 'Import into' }).textContent())?.includes(
          'E2E A',
        ) ?? false,
        'import to start on the tab’s profile',
      )
      // Refused: the file is not a cookie export; nothing is added and the person can retry.
      await chooseImportFile(run, join(folder, 'refused.txt'))
      await receipt(page).filter({ hasText: 'Cerin cannot import that file.' }).waitFor()
      await page.screenshot({ path: join(artifacts, 'import-refused.png') })
      await page.getByRole('button', { name: 'Try again' }).click()
      // Two live cookies and one expired: two imported, one skipped.
      await chooseImportFile(run, join(folder, 'cookies.txt'))
      await receipt(page)
        .filter({ hasText: 'Imported 2 of 3 cookies into E2E A. 1 were not imported.' })
        .waitFor()
      await page.screenshot({ path: join(artifacts, 'import-counts.png') })
      // A partial import is finished: Done closes it, and the next import starts afresh.
      await page.getByRole('button', { name: 'Done', exact: true }).click()
      await page
        .getByRole('dialog')
        .filter({ hasText: 'Import cookies' })
        .waitFor({ state: 'hidden' })
      await openImport(page)
      // Cancel while the picker is still open: the file chosen afterwards is not imported.
      await run.main!(
        // The statement's value is the held Promise, so it ends on a string the inspector need not await.
        'globalThis.__e2e.hold = new Promise((release) => (globalThis.__e2e.release = release)); "held"',
      )
      await chooseImportFile(run, join(folder, 'canceled.txt'))
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
      await run.main!('globalThis.__e2e.hold = null; globalThis.__e2e.release()')
      await receipt(page).filter({ hasText: 'Import canceled. No cookies were added.' }).waitFor()
      await page.screenshot({ path: join(artifacts, 'import-canceled.png') })
      await page.getByRole('button', { name: 'Done' }).first().click()
      await inPage(page, 'location.reload()')
      await showing(page, `${fixture}/id?tab=a`, ids.aPartition)
      const cookie = (await identity(page)).cookie

      must(
        cookie.includes('imported_one=imported_one-value') &&
          cookie.includes('imported_two=imported_two-value'),
        `A to hold the imported cookies, got ${cookie}`,
      )
      must(
        !cookie.includes('expired') && !cookie.includes('canceled_cookie'),
        `no expired or canceled cookie in A, got ${cookie}`,
      )
      await selectTab(browserTab(page, fixture, 'default'))
      must(
        !(await identity(page)).cookie.includes('imported_'),
        'Default not to get A’s imported cookies',
      )
    },
  },
  {
    name: 'cookie file import: a cookie listed twice is stored once, with its last value',
    run: async (run) => {
      const { page, fixture, ids, notes } = run
      const file = join(artifacts, 'cookie-files', 'duplicates.txt')
      const future = Math.floor(Date.now() / 1000) + 86_400 * 30
      const line = (name: string, value: string) =>
        ['127.0.0.1', 'FALSE', '/', 'FALSE', String(future), name, value].join('\t')

      writeFileSync(
        file,
        [
          '# Netscape HTTP Cookie File',
          line('dup_cookie', 'first'),
          line('dup_cookie', 'second'),
          line('dup_other', 'only'),
        ].join('\n'),
      )
      await selectTab(browserTab(page, fixture, 'a'))
      await showing(page, `${fixture}/id?tab=a`, ids.aPartition)
      await openImport(page)
      await chooseImportFile(run, file)
      const done = receipt(page).filter({ hasText: /into E2E A\./ })

      await done.waitFor()
      notes.push(`duplicate lines receipt: ${String(await done.textContent())}`)
      await page.screenshot({ path: join(artifacts, 'import-duplicates.png') })
      await page.getByRole('button', { name: 'Done', exact: true }).click()
      await inPage(page, 'location.reload()')
      await showing(page, `${fixture}/id?tab=a`, ids.aPartition)
      const cookie = (await identity(page)).cookie

      must(
        cookie
          .split('; ')
          .filter((pair) => pair.startsWith('dup_cookie='))
          .join() === 'dup_cookie=second' && cookie.includes('dup_other=only'),
        `A to hold dup_cookie once with its last value and dup_other, got ${cookie}`,
      )
      await selectTab(browserTab(page, fixture, 'default'))
      must(!(await identity(page)).cookie.includes('dup_'), 'Default not to get the duplicates')
    },
  },
  {
    name: 'a profile deleted in Manage profiles closes its tabs instead of opening them elsewhere',
    run: async ({ page, fixture }) => {
      await openTab(page, `${fixture}/id?tab=c`)
      await createProfile(page, 'E2E C')
      await moreMenu(page)
      await page.getByRole('menuitem', { name: 'Profile', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Manage profiles' }).click()
      // Toasts are dialogs too, so the row is looked up in Manage profiles itself.
      await page
        .getByRole('dialog')
        .filter({ hasText: 'Manage profiles' })
        .getByRole('listitem')
        .filter({ hasText: /^E2E C/ })
        .getByRole('button', { name: 'Delete' })
        .click()
      await page
        .getByRole('alertdialog', { name: 'Delete E2E C?' })
        .getByRole('button', { name: 'Delete profile' })
        .click()
      await toast(page, 'Deleted E2E C.').waitFor()
      await page.keyboard.press('Escape')
      await until(
        'C’s tab to close',
        async () => (await browserTab(page, fixture, 'c').count()) === 0,
        10_000,
      )
    },
  },
]
