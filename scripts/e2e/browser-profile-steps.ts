// Profiles: canonical creation, separate cookies and storage, switching, Files and Back, the v2
// Default-only projection, and Grab and Draw staying off until a page loads.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import { UUID } from './browser-profile-fixture.ts'
import {
  toolbar,
  browserTab,
  selectTab,
  catalog,
  showing,
  identity,
  setIdentity,
  expectIdentity,
  newTab,
  openTab,
  moreMenu,
  closeMenu,
  createProfile,
  switchTo,
  workspaceStorage,
} from './browser-profile-helpers.ts'
import { artifacts, until } from './processes.ts'

import type { ProfileStep } from './browser-profile-fixture.ts'

export const profileSteps: ProfileStep[] = [
  {
    name: 'a Default tab keeps its own cookie and storage, written where a build without profiles reads it',
    run: async ({ page, fixture, notes }) => {
      await openTab(page, `${fixture}/id?tab=default`)
      await expectIdentity(page, null, 'a fresh Default page')
      await setIdentity(page, 'default')
      await expectIdentity(page, 'default', 'Default after writing')
      await until('the Default tab to be saved', async () =>
        (await workspaceStorage(page)).v2?.[1].includes('tab=default'),
      )
      const { v2, envelope } = await workspaceStorage(page)

      notes.push(
        `legacy v2 before any profile: ${v2?.[0]} (${String(v2?.[1].length)} chars); envelope: ${envelope ? 'present' : 'absent'}`,
      )
      writeFileSync(
        join(artifacts, 'storage-default-only.json'),
        JSON.stringify({ v2, envelope }, null, 2),
      )
    },
  },
  {
    name: 'profiles A and B get canonical ids from create, and the same URL has a separate identity in each',
    run: async ({ page, fixture, ids, notes }) => {
      for (const [key, name] of [
        ['a', 'E2E A'],
        ['b', 'E2E B'],
      ] as const) {
        const url = `${fixture}/id?tab=${key}`

        await openTab(page, url)
        await expectIdentity(page, 'default', `${key}'s tab before its profile`)
        const created = await createProfile(page, name)

        ids[key] = created.id
        ids[`${key}Partition`] = created.partition
        await showing(page, url, created.partition)
        await expectIdentity(page, null, `a fresh ${name}`)
        await setIdentity(page, key)
        await expectIdentity(page, key, `${name} after writing`)
      }
      must(ids.a !== ids.b, 'A and B to have different ids')
      notes.push(`created ids: A=${ids.a} (${ids.aPartition}), B=${ids.b} (${ids.bPartition})`)
      await page.screenshot({ path: join(artifacts, 'profiles-b-tab.png') })
    },
  },
  {
    name: 'switching a tab between profiles reopens the same page in each identity',
    run: async ({ page, fixture, ids }) => {
      const url = `${fixture}/id?tab=b`
      const defaultPartition = (await catalog(page)).find(
        (profile) => profile.id === 'default',
      )?.partition

      await switchTo(page, 'E2E A')
      await showing(page, url, ids.aPartition)
      await expectIdentity(page, 'a', 'B’s tab switched to A')
      await switchTo(page, 'Default')
      await showing(page, url, defaultPartition)
      await expectIdentity(page, 'default', 'B’s tab switched to Default')
      await switchTo(page, 'E2E B')
      await showing(page, url, ids.bPartition)
      await expectIdentity(page, 'b', 'B’s tab switched back to B')
    },
  },
  {
    name: 'Files, then back to a profile tab: the page and its profile are as they were',
    run: async ({ page, fixture, ids }) => {
      const search = await newTab(page)

      await search.fill('Files')
      await page.getByRole('option', { name: /Files/ }).first().waitFor()
      await search.press('Enter')
      await page
        .locator('button')
        .filter({ hasText: /^Files$/ })
        .first()
        .waitFor()
      await selectTab(browserTab(page, fixture, 'a'))
      await showing(page, `${fixture}/id?tab=a`, ids.aPartition)
      await expectIdentity(page, 'a', 'A’s tab after Files')
    },
  },
  {
    name: 'the v2 key keeps Default tabs only; profile tabs and ids live in the envelope',
    run: async ({ page, ids }) => {
      await until('the profile tabs to be saved', async () => {
        const { envelope } = await workspaceStorage(page)

        return envelope?.[1].includes(ids.a) && envelope[1].includes(ids.b)
      })
      const { v2, envelope } = await workspaceStorage(page)

      writeFileSync(
        join(artifacts, 'storage-with-profiles.json'),
        JSON.stringify({ v2, envelope }, null, 2),
      )
      must(!!v2 && v2[1].includes('tab=default'), 'v2 to keep the Default tab')
      for (const leak of ['tab=a', 'tab=b', ids.a, ids.b, 'browserProfileId'])
        must(!v2[1].includes(leak), `v2 not to hold ${leak}`)
      const parsed = JSON.parse(envelope![1]) as {
        version: number
        buckets: Record<
          string,
          { tabs: { tab: { browserProfileId: string; navHistory: { browserUrl?: string }[] } }[] }
        >
      }
      const tabs = Object.values(parsed.buckets).flatMap((bucket) => bucket.tabs)

      must(parsed.version === 1, 'envelope version 1')
      must(
        tabs.some(
          (entry) =>
            entry.tab.browserProfileId === ids.a && JSON.stringify(entry.tab).includes('tab=a'),
        ),
        'the envelope to hold A’s tab with A’s id',
      )
      must(
        tabs.some(
          (entry) =>
            entry.tab.browserProfileId === ids.b && JSON.stringify(entry.tab).includes('tab=b'),
        ),
        'the envelope to hold B’s tab with B’s id',
      )
      must(
        tabs.every((entry) => UUID.test(entry.tab.browserProfileId)),
        'every envelope id to be canonical',
      )
    },
  },
  {
    name: 'Grab and Draw are off until a page has loaded',
    run: async ({ page, fixture, releaseSlow }) => {
      const search = await newTab(page)

      await search.fill(`${fixture}/slow`)
      await page.getByRole('option').filter({ visible: true }).first().waitFor()
      await search.press('Enter')
      await toolbar(page).waitFor()
      await moreMenu(page)
      const grab = page.getByRole('menuitem', { name: 'Grab page element' })
      const draw = page.getByRole('menuitem', { name: 'Draw on screenshot' })

      must(
        (await grab.getAttribute('aria-disabled')) === 'true',
        'Grab to be off while the page loads',
      )
      must(
        (await draw.getAttribute('aria-disabled')) === 'true',
        'Draw to be off while the page loads',
      )
      must(
        (await grab.getAttribute('title')) === 'Open a page first, then grab an element.',
        'Grab to say why it is off',
      )
      await page.screenshot({ path: join(artifacts, 'screenshot-disabled.png') })
      await closeMenu(page)
      releaseSlow()
      await showing(page, `${fixture}/slow`)
      await moreMenu(page)
      await until(
        'Grab to turn on',
        async () => (await grab.getAttribute('aria-disabled')) !== 'true',
        10_000,
      )
      await closeMenu(page)
    },
  },
]
