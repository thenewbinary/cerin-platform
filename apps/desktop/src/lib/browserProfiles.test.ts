import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chromeProblem, importReceipt } from './browserCookieImport.ts'
import {
  bindProfile,
  deleteBody,
  deleteProblem,
  profileNameProblem,
  tooManyProfiles,
} from './browserProfiles.ts'

import type {
  BrowserCookieImportResult,
  BrowserCookieSource,
  BrowserErrorCode,
  BrowserProfile,
} from '../api/browser-profiles'

const profile = (
  id: string,
  name: string,
  extra: Partial<BrowserProfile> = {},
): BrowserProfile => ({
  id,
  name,
  partition: `persist:cerin-browser-${id}`,
  isDefault: false,
  state: 'active',
  createdAt: '2026-11-30T00:00:00.000Z',
  updatedAt: '2026-11-30T00:00:00.000Z',
  ...extra,
})
const profiles = [
  profile('default', 'Default', { isDefault: true, partition: 'persist:browser' }),
  profile('a', 'Work'),
]

test('a profile name is trimmed, bounded and unique regardless of case', () => {
  assert.equal(profileNameProblem('   ', profiles), 'Enter a profile name.')
  assert.equal(
    profileNameProblem('x'.repeat(81), profiles),
    'Profile names can be up to 80 characters.',
  )
  assert.equal(profileNameProblem(` ${'x'.repeat(80)} `, profiles), null)
  assert.equal(
    profileNameProblem(' work ', profiles),
    'A profile named work already exists. Choose a different name.',
  )
  assert.equal(
    profileNameProblem('default', profiles),
    'A profile named default already exists. Choose a different name.',
  )
  // Renaming a profile to a new case of its own name is not a clash.
  assert.equal(profileNameProblem('WORK', profiles, profiles[1]), null)
})

test('a tab mounts only an active listed profile and never falls back to Default', () => {
  const ready = {
    status: 'ready' as const,
    profiles: [...profiles, profile('q', 'Old', { state: 'quarantined' })],
  }

  assert.deepEqual(bindProfile({ status: 'loading' }), { status: 'loading' })
  assert.deepEqual(bindProfile({ status: 'error', code: 'catalog-corrupt' }), {
    status: 'blocked',
    reason: 'catalog',
  })
  const fallback = bindProfile(ready)

  assert.equal(fallback.status === 'ready' && fallback.profile.partition, 'persist:browser')
  const work = bindProfile(ready, 'a')

  assert.equal(work.status === 'ready' && work.profile.partition, 'persist:cerin-browser-a')
  assert.deepEqual(bindProfile(ready, 'q'), { status: 'blocked', reason: 'profile' })
  assert.deepEqual(bindProfile(ready, 'gone'), { status: 'blocked', reason: 'profile' })
})

test('the profile limit counts only active profiles', () => {
  const many = Array.from({ length: 50 }, (_, index) => profile(String(index), `P${index}`))

  assert.equal(tooManyProfiles(many), true)
  many[0] = { ...many[0], state: 'quarantined' }
  assert.equal(tooManyProfiles(many), false)
})

test('deleting names the tabs it closes and each refusal honestly', () => {
  assert.match(deleteBody(0), /^This deletes the profile’s/)
  assert.match(deleteBody(1), /^This closes 1 open tab in this profile\./)
  assert.match(deleteBody(3), /^This closes 3 open tabs in this profile\./)
  assert.equal(
    deleteProblem('profile-in-use', 'Work'),
    'Work is still in use by a tab, download or import, so it was not deleted. Close it, then try again.',
  )
  assert.equal(
    deleteProblem('cleanup-failed', 'Work'),
    'Could not finish deleting Work. It stays unavailable until you delete it again.',
  )
  assert.equal(
    deleteProblem('default-profile-immutable', 'Default'),
    'The Default profile cannot be deleted.',
  )
  assert.equal(deleteProblem('catalog-write-failed', 'Work'), 'Could not delete Work. Try again.')
})

const done = (fields: Partial<BrowserCookieImportResult>, source: BrowserCookieSource = 'file') =>
  importReceipt(
    {
      ok: true,
      value: {
        profileId: 'a',
        source,
        outcome: 'commit-completed',
        applied: 0,
        skipped: 0,
        failed: 0,
        durability: 'not-written',
        error: null,
        ...fields,
      },
    },
    source,
    'Work',
  )
const refused = (code: BrowserErrorCode, source: BrowserCookieSource = 'file') =>
  importReceipt({ ok: false, error: { code, entity: 'cookie-import' } }, source, 'Work')
const failedBefore = (error: BrowserErrorCode, source: BrowserCookieSource) =>
  done({ outcome: 'failed-before-commit', error }, source)

test('a refused import before any write picks its row by code', () => {
  assert.deepEqual(refused('catalog-corrupt').footer, 'done')
  assert.deepEqual(refused('profile-not-found'), {
    lines: ['That profile no longer exists. Choose another profile and try again.'],
    footer: 'retry',
  })
  assert.equal(
    refused('profile-in-use').lines[0],
    'Work is busy. Wait for the other import or change to finish, then try again.',
  )
  assert.equal(
    refused('not-authorized', 'safari').lines[0],
    'Could not import cookies from Safari. Nothing was added to Work.',
  )
  assert.deepEqual(refused('canceled-before-commit'), {
    lines: ['Import canceled. No cookies were added.'],
    footer: 'retry',
  })
})

test('source failures name what went wrong for each source', () => {
  const cases: [BrowserErrorCode, BrowserCookieSource, string][] = [
    ['source-permission-denied', 'chrome', 'Cerin could not get access to Chrome cookies.'],
    ['source-permission-denied', 'safari', 'Choose a copy of Cookies.binarycookies'],
    ['source-permission-denied', 'file', 'Choose a file you can open'],
    ['source-unavailable', 'chrome', 'Could not find Chrome on this Mac.'],
    ['source-unavailable', 'safari', 'Could not open that file.'],
    ['source-unsupported', 'chrome', 'requires the installed Cerin app on macOS'],
    ['source-unsupported', 'safari', 'format Cerin does not support'],
    ['source-unsupported', 'file', 'Use a Netscape cookies.txt'],
    ['source-corrupt', 'chrome', 'Chrome profile’s cookies'],
    ['source-corrupt', 'safari', 'Choose a Cookies.binarycookies file'],
    ['source-corrupt', 'file', 'Choose a cookie export'],
    ['source-too-large', 'chrome', 'This Chrome cookie database is too large'],
    ['source-too-large', 'safari', 'up to 16 MB and 5,000 cookies'],
    ['commit-failed', 'file', 'Could not import cookies from the cookie file.'],
  ]

  for (const [error, source, expected] of cases) {
    const receipt = failedBefore(error, source)

    assert.ok(receipt.lines[0]?.includes(expected), `${error}/${source}: ${receipt.lines[0]}`)
    assert.equal(receipt.footer, 'retry')
  }
})

test('success needs a flushed write; partial and empty imports say so', () => {
  assert.deepEqual(done({ applied: 1, durability: 'flushed' }, 'chrome'), {
    lines: [
      'Imported 1 cookie from Chrome into Work.',
      'Open pages in Work may need a reload to show you as signed in.',
    ],
    footer: 'done',
  })
  assert.equal(
    done({ applied: 4, durability: 'flushed' }).lines[0],
    'Imported 4 cookies from the cookie file into Work.',
  )
  assert.deepEqual(
    done({ outcome: 'partial', applied: 4, skipped: 2, failed: 1, durability: 'flushed' }),
    {
      lines: [
        'Imported 4 of 7 cookies into Work. 3 were not imported.',
        'Expired cookies are skipped, and cookies the profile refused are not added.',
        'Open pages in Work may need a reload to show you as signed in.',
      ],
      footer: 'done',
    },
  )
  // Cancel after the first write reports what was added, never "canceled".
  assert.equal(
    done({ outcome: 'canceled-before-commit', applied: 2, durability: 'flushed' }).lines[0],
    'Imported 2 of 2 cookies into Work. 0 were not imported.',
  )
  assert.deepEqual(done({ skipped: 5 }), {
    lines: ['No cookies were imported. 5 were expired or refused.'],
    footer: 'retry',
  })
  assert.deepEqual(done({}), { lines: ['That file has no cookies to import.'], footer: 'done' })
  assert.equal(
    done({ durability: 'flushed' }, 'safari').lines[0],
    'No cookies found in Safari. Check that you are signed in to sites there, then try again.',
  )
})

test('an unconfirmed write is never reported as success or as nothing added', () => {
  const unsaved =
    'Cerin added 3 of 4 cookies to Work, but could not confirm they were saved. Some may be lost when you quit Cerin. Import again to be sure.'

  for (const fields of [
    { outcome: 'commit-completed-but-flush-failed', durability: 'failed' },
    { durability: 'unknown' },
    { durability: 'flushed', error: 'flush-failed' },
  ] as Partial<BrowserCookieImportResult>[]) {
    assert.deepEqual(done({ applied: 3, failed: 1, ...fields }), {
      lines: [unsaved],
      footer: 'again',
    })
  }
  const uncertain = {
    lines: [
      'Cerin could not confirm what was added to Work. Open pages may show some cookies. Import again to be sure.',
    ],
    footer: 'again',
  }

  assert.deepEqual(
    done({ outcome: 'failed-before-commit', durability: 'unknown', error: 'commit-failed' }),
    uncertain,
  )
  assert.deepEqual(done({ outcome: 'canceled-before-commit', durability: 'failed' }), uncertain)
})

test('a Chrome profile that cannot be read says why, and unknown reasons say unsupported', () => {
  assert.match(
    chromeProblem('source-corrupt'),
    /^Cerin could not read this Chrome profile’s cookies\./,
  )
  assert.match(chromeProblem('source-too-large'), /^This Chrome cookie database is too large/)
  assert.match(chromeProblem('source-unavailable'), /^Could not find Chrome on this Mac\./)
  assert.match(
    chromeProblem('source-permission-denied'),
    /^Cerin could not get access to Chrome cookies\./,
  )
  assert.match(chromeProblem(null), /^Cerin cannot import from this Chrome profile\./)
  assert.match(
    chromeProblem('source-unsupported'),
    /^Cerin cannot import from this Chrome profile\./,
  )
})
