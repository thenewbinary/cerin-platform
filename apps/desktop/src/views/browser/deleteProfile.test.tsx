import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'

import type { BrowserProfile } from '../../api/browser-profiles'

type Answer = { ok: true } | { ok: false; error: { code: string } }

const answers: Answer[] = []
const shown: { type: string; title: string; id: string }[] = []
const closed: string[] = []

mock.module('../../api', () => ({
  api: { browserProfileDelete: () => Promise.resolve(answers.shift()) },
}))
mock.module('../../app/workspace/store/dockBrowserTabs', () => ({
  closeWorkspaceTab: mock(),
  profileTabIds: () => [],
}))
mock.module('../../hooks/useBrowserProfiles', () => ({
  refreshBrowserProfiles: () => Promise.resolve(),
  useBrowserProfiles: () => ({ status: 'ready', profiles: [] }),
}))
// Error toasts are keyed by their text, as the real manager does.
const add = (type: string) => (title: string) => {
  const id = `${type}:${title}`

  shown.push({ type, title, id })

  return id
}

mock.module('../../components/ui/toast', () => ({
  toast: { error: add('error'), success: add('success'), apiError: add('error') },
  toastManager: { close: (id: string) => closed.push(id) },
}))

const { deleteProfile } = await import('./deleteProfile')

const profile = (id: string, name: string) =>
  ({ id, name, isDefault: false, state: 'active' }) as unknown as BrowserProfile

test('a delete that goes through closes the profile’s earlier refusal', async () => {
  const work = profile('p-work', 'Work')

  answers.push({ ok: false, error: { code: 'profile-in-use' } })
  await deleteProfile(work)
  const refusal = shown.at(-1)

  assert.equal(refusal?.type, 'error')
  assert.deepEqual(closed, [])

  // Still held: the refusal stays, and stays the only one.
  answers.push({ ok: false, error: { code: 'profile-in-use' } })
  await deleteProfile(work)
  assert.deepEqual(closed, [])

  answers.push({ ok: true })
  await deleteProfile(work)
  assert.deepEqual(closed, [refusal?.id])
  assert.equal(shown.at(-1)?.type, 'success')
})

test('a delete that goes through leaves another profile’s refusal open', async () => {
  closed.length = 0
  answers.push({ ok: false, error: { code: 'profile-in-use' } })
  await deleteProfile(profile('p-a', 'A'))
  answers.push({ ok: true })
  await deleteProfile(profile('p-b', 'B'))
  assert.deepEqual(closed, [])
})
