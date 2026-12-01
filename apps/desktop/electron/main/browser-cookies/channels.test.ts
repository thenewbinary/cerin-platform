import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseCookieImportRequest } from './request.ts'
import { CookieImportError } from './types.ts'

test('cookie IPC accepts only profile, source enum and opaque candidate id', () => {
  assert.deepEqual(
    parseCookieImportRequest({
      profileId: 'default',
      source: 'chrome',
      sourceCandidateId: 'a'.repeat(32),
    }),
    {
      profileId: 'default',
      source: 'chrome',
      sourceCandidateId: 'a'.repeat(32),
    },
  )
})

test('cookie IPC rejects renderer paths, unknown fields, sources and oversized candidates', () => {
  for (const value of [
    { profileId: 'default', source: 'file', path: '/Users/owner/Cookies' },
    { profileId: 'default', source: 'firefox' },
    { profileId: 7, source: 'file' },
    { profileId: 'default', source: 'file', sourceCandidateId: 'x'.repeat(129) },
    null,
    [],
  ])
    assert.throws(
      () => parseCookieImportRequest(value),
      (error: unknown) => error instanceof CookieImportError && error.code === 'invalid-input',
    )
})
