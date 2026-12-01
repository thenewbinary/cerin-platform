// Browser profiles, cookie file import and page screenshots in the dock browser, and Bot role faces.
import { cookieImportSteps } from './browser-cookie-import-steps.ts'
import { profileSteps } from './browser-profile-steps.ts'
import { restartSteps } from './browser-restart-steps.ts'
import { screenshotSteps } from './browser-screenshot-steps.ts'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import { artifacts, until } from './processes.ts'

import type { ProfileStep } from './browser-profile-fixture.ts'

export const browserProfileSteps: ProfileStep[] = [
  ...profileSteps,
  ...screenshotSteps,
  ...cookieImportSteps,
  ...restartSteps,
]

/** Six role faces in the New Bot grid; one picked at create and another in Change avatar, read back from the server. */
export const avatarSteps: ProfileStep[] = [
  {
    name: 'a Bot created with a role face, then changed, keeps the face it was saved with',
    run: async ({ page, stack, notes }) => {
      const roles = {
        Ops: '30-ops',
        Finance: '31-finance',
        Marketing: '32-marketing',
        Product: '33-product',
        Assistant: '34-assistant',
        Research: '35-research',
      }
      const saved = async () => {
        const reply = await fetch(
          `${stack.apiUrl}/agent/conversations?teamId=${stack.teamId}&bots=true`,
          {
            headers: { authorization: `Bearer ${stack.token}` },
          },
        )
        const { conversations } = (await reply.json()) as {
          conversations: { title?: string; avatar?: string }[]
        }

        return conversations.find((bot) => bot.title === 'E2E Face')?.avatar
      }
      const checkGrid = async () => {
        const grid = page.getByRole('radiogroup', { name: 'Avatar' })

        for (const [label, file] of Object.entries(roles)) {
          const image = grid.getByRole('radio', { name: label, exact: true }).locator('img').first()

          await image.waitFor()
          const [src, width] = await image.evaluate(
            (img) =>
              [(img as HTMLImageElement).src, (img as HTMLImageElement).naturalWidth] as const,
          )

          must(
            src.endsWith(`/bot-avatars/${file}.png`) && width > 0,
            `${label}'s artwork to load, got ${src} ${String(width)}`,
          )
        }
        // The 29 earlier characters stay on offer after the roles.
        must((await grid.getByRole('radio').count()) === 35, 'all 35 faces in the grid')
        for (const [label, file] of [
          ['Vermeer girl', '01-vermeer-girl'],
          ['Amelia Earhart', '29-amelia-earhart'],
        ]) {
          const image = grid.getByRole('radio', { name: label, exact: true }).locator('img').first()

          await image.scrollIntoViewIfNeeded()
          await until(
            `${label}'s earlier artwork to load`,
            async () => {
              const [src, width] = await image.evaluate(
                (img) =>
                  [(img as HTMLImageElement).src, (img as HTMLImageElement).naturalWidth] as const,
              )

              must(
                src.endsWith(`/bot-avatars/${file}.svg`) && width > 0,
                `${label}'s earlier artwork, got ${src} ${String(width)}`,
              )

              return true
            },
            10_000,
          )
        }

        return grid
      }

      await page.getByRole('tab', { name: 'Bots' }).click()
      await page.getByRole('button', { name: 'New Bot', exact: true }).click()
      await page.getByRole('textbox', { name: 'Bot name' }).fill('E2E Face')
      const grid = await checkGrid()

      await grid.getByRole('radio', { name: 'Ops', exact: true }).click()
      await page.screenshot({ path: join(artifacts, 'avatar-create.png') })
      const create = page.getByRole('button', { name: 'Create', exact: true })

      // Create waits for the runtime list, so a click before it loads does nothing.
      await until('Create to be enabled', () => create.isEnabled())
      await create.click()
      await until('the Bot to be saved with Ops', async () => (await saved()) === '30-ops')
      const row = page
        .locator('aside [data-sidebar-row]')
        .filter({ has: page.getByText('E2E Face', { exact: true }) })
        .first()

      await row.locator('img[src$="/bot-avatars/30-ops.png"]').first().waitFor()
      await row.click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Change avatar' }).click()
      must(
        (await (
          await checkGrid()
        )
          .getByRole('radio', { name: 'Ops', exact: true })
          .getAttribute('aria-checked')) === 'true',
        'Ops to be the saved choice',
      )
      await page
        .getByRole('radiogroup', { name: 'Avatar' })
        .getByRole('radio', { name: 'Research', exact: true })
        .click()
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      await until(
        'the Bot to be saved with Research',
        async () => (await saved()) === '35-research',
      )
      await row.locator('img[src$="/bot-avatars/35-research.png"]').first().waitFor()
      await row.click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Change avatar' }).click()
      must(
        (await page
          .getByRole('radiogroup', { name: 'Avatar' })
          .getByRole('radio', { name: 'Research', exact: true })
          .getAttribute('aria-checked')) === 'true',
        'Research to be checked when the dialog reopens',
      )
      await page.screenshot({ path: join(artifacts, 'avatar-reopened.png') })
      await page.keyboard.press('Escape')
      notes.push(`avatar saved: 30-ops at create, 35-research after edit (server read back)`)
    },
  },
]
