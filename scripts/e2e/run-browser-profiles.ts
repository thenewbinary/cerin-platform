// Browser profiles, cookie import, screenshots and Bot avatars on one app whose data
// directory E2E_USER_DATA names: the run stops before signing in if the app uses another.
import { readlinkSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { browserHandBackScenarios } from './browser-hand-back-scenarios.ts'
import { mainInspector, startFixture, stubMain } from './browser-profile-fixture.ts'
import { avatarSteps, browserProfileSteps } from './browser-profile-scenarios.ts'
import { catalogSteps } from './browser-catalog-steps.ts'
import { startDesktop } from './desktop.ts'
import { artifacts, logPath, stopAll, until, within } from './processes.ts'
import { signInScenarios } from './sign-in-scenarios.ts'
import { startStack } from './stack.ts'

import type { ProfileRun, ProfileStep } from './browser-profile-fixture.ts'
import type { Desktop } from './desktop.ts'
import type { Page } from 'playwright-core'

const suffix = process.env.E2E_SUFFIX
const expectedUserData = process.env.E2E_USER_DATA
const env = {
  NODE_OPTIONS: '--inspect=127.0.0.1:0',
  ...(process.env.CERIN_LOCAL_RUNTIME_DIR
    ? { CERIN_LOCAL_RUNTIME_DIR: process.env.CERIN_LOCAL_RUNTIME_DIR }
    : {}),
}
const results: { name: string; ok: boolean; error?: string }[] = []
const notes: string[] = []
// A step that outlives this has wedged the app; the steps after it are reported as not run.
const STEP_MS = 4 * 60_000
const RUN_MS = 45 * 60_000
let desktop: Desktop | undefined
let wedged: string | undefined

setTimeout(() => {
  console.error(
    `The run did not finish in ${String(RUN_MS)} ms; stopping it. Logs are in ${artifacts}`,
  )
  void within('stopping the run', 30_000, stopAll()).finally(() => process.exit(1))
}, RUN_MS).unref()

/** Closes what a failed step left open, a drawing's discard confirm included. */
async function closeDialogs(page: Page) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const discard = page.getByRole('button', { name: 'Discard', exact: true })

    if ((await discard.count()) > 0) await discard.first().click()
    else if ((await page.locator('[role=dialog],[role=alertdialog]').count()) > 0)
      await page.keyboard.press('Escape')
    else return
  }
}

async function open(apiUrl: string, vitePort?: number): Promise<Desktop> {
  const started = await startDesktop(apiUrl, { suffix, env, vitePort })
  const real = realpathSync(started.profile)

  console.log(`user-data ${started.profile} -> ${readlinkSync(started.profile)} (${real})`)
  if (started.profile !== expectedUserData || !real.startsWith('/Volumes/Lexar/'))
    throw new Error(
      `The app's data is at ${started.profile} (${real}), not ${String(expectedUserData)}`,
    )
  started.page.setDefaultTimeout(30_000)

  return started
}

try {
  if (!suffix || !expectedUserData) throw new Error('Set E2E_SUFFIX and E2E_USER_DATA')
  console.log(`Artifacts: ${artifacts}`)
  const stack = await startStack()

  desktop = await open(stack.apiUrl)
  for (const scenario of signInScenarios) await scenario.run(desktop.page, stack)
  const fixture = await startFixture()
  const run: ProfileRun = {
    page: desktop.page,
    stack,
    desktop,
    fixture: fixture.url,
    releaseSlow: fixture.releaseSlow,
    main: null,
    userData: realpathSync(desktop.profile),
    ids: {},
    notes: [],
    restart: async (whileStopped) => {
      // localStorage belongs to the page's origin, so the app comes back on the same Vite port.
      // As in run-real-disk.ts, only the HTTP cache of the stopped server's modules goes.
      // The app quits as a person quits it, through app.quit(). An app that opened no window was already stopped by the start that waited for one.
      const { vitePort, profile, page } = desktop!

      if (!page.isClosed()) {
        const closed = page.waitForEvent('close', { timeout: 30_000 })

        await run.main?.("require('electron').app.quit(); 'quitting'").catch(() => 'gone')
        await closed
        // Chromium removes its lock, a dangling symlink, only once the whole app has shut down.
        await until(
          'the app to finish quitting',
          async () => {
            try {
              readlinkSync(join(profile, 'SingletonLock'))

              return false
            } catch {
              return true
            }
          },
          30_000,
        )
      }
      await desktop!.stop()
      rmSync(join(profile, 'Cache'), { recursive: true, force: true })
      whileStopped?.()
      desktop = await open(stack.apiUrl, vitePort)
      Object.assign(run, {
        page: desktop.page,
        desktop,
        main: await mainInspector(logPath('desktop')),
      })
      await stubMain(run)
      // The window comes back on whatever view it was saved on, so the shell's dock toggle marks it ready.
      await desktop.page.getByRole('button', { name: /^(Open|Close) workspace panel$/ }).waitFor()
    },
  }

  run.main = await mainInspector(logPath('desktop'))
  run.notes.push(
    `main process inspector: ${run.main ? String(await stubMain(run)) : 'unavailable'}`,
  )
  const step = async ({ name, run: body }: ProfileStep) => {
    if (wedged) {
      results.push({ name, ok: false, error: `not run: "${wedged}" did not settle` })
      console.error(`SKIP ${name}`)

      return
    }
    try {
      await within(name, STEP_MS, body(run))
      results.push({ name, ok: true })
      console.log(`PASS ${name}`)
    } catch (error) {
      results.push({ name, ok: false, error: String(error) })
      console.error(`FAIL ${name}\n${String(error)}`)
      const path = join(artifacts, `fail-${String(results.length)}.png`)
      const settled = await within(
        'the failure screenshot',
        15_000,
        run.page.screenshot({ path, timeout: 10_000 }),
      )
        .then(() => within('closing dialogs after a failure', 15_000, closeDialogs(run.page)))
        .then(
          () => true,
          (reason: unknown) => {
            console.error(String(reason))

            return false
          },
        )

      if (!settled || String(error).includes(`${name} did not finish`)) wedged = name
    }
  }

  for (const profileStep of browserProfileSteps) await step(profileStep)
  for (const avatarStep of avatarSteps) await step(avatarStep)
  for (const scenario of browserHandBackScenarios)
    await step({ name: scenario.name, run: ({ page }) => scenario.run(page, stack) })
  // Last: it restarts the app twice, on a damaged profile catalog and then on the saved one.
  for (const catalogStep of catalogSteps) await step(catalogStep)
  notes.push(...run.notes)
} catch (error) {
  results.push({ name: 'setup', ok: false, error: String(error) })
  console.error(error)
} finally {
  for (const note of notes) console.log(`NOTE ${note}`)
  writeFileSync(join(artifacts, 'results.json'), JSON.stringify({ results, notes }, null, 2))
  await within('closing the app', 30_000, desktop?.close() ?? Promise.resolve()).catch(
    (error: unknown) => console.error(String(error)),
  )
  await within('stopping the stack', 60_000, stopAll()).catch((error: unknown) =>
    console.error(String(error)),
  )
}
process.exit(results.every((result) => result.ok) ? 0 : 1)
