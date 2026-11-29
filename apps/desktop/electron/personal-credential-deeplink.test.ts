import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  completePersonalCredentialUrl,
  personalCredentialProviderOf,
} from './personal-credential-deeplink.ts'

const never = () => Promise.reject(new Error('should not be called'))

test('claims the staged grant with the one-time code', async () => {
  const calls: string[][] = []
  const result = await completePersonalCredentialUrl(
    'cerin://personal-credential?provider=github&state=s&code=c',
    (provider, state, code) => {
      calls.push([provider, state, code])

      return Promise.resolve({
        id: 'c1',
        provider,
        login: 'fong',
        workspaceName: null,
        connectedAt: 'now',
      })
    },
  )

  assert.deepEqual(calls, [['github', 's', 'c']])
  assert.deepEqual(result, {
    provider: 'github',
    completed: true,
    login: 'fong',
    teamId: null,
    state: 's',
  })
})

test('passes a provider error through without completing', async () => {
  const result = await completePersonalCredentialUrl(
    'cerin://personal-credential?provider=linear&error=access_denied',
    never,
  )

  assert.deepEqual(result, { provider: 'linear', error: 'access_denied' })
})

test('reports the backend error code of a failed claim', async () => {
  const err = new Error(
    `__ATLAS_API_ERROR__${JSON.stringify({ message: 'gone', code: 'oauth_not_ready' })}`,
  )
  const result = await completePersonalCredentialUrl(
    'cerin://personal-credential?provider=github&state=s&code=c',
    () => Promise.reject(err),
  )

  assert.deepEqual(result, { provider: 'github', error: 'oauth_not_ready', state: 's' })
})

test('ignores unknown providers and other links', async () => {
  assert.equal(
    await completePersonalCredentialUrl('cerin://personal-credential?provider=x', never),
    null,
  )
  assert.equal(await completePersonalCredentialUrl('cerin://open', never), null)
})

test('claims a catalog connection whose service named no account', async () => {
  const calls: string[][] = []
  const result = await completePersonalCredentialUrl(
    'cerin://personal-credential?provider=composio%3Aquickbooks&state=s2&code=c2',
    (provider, state, code) => {
      calls.push([provider, state, code])

      return Promise.resolve({
        id: 'c2',
        provider,
        login: null,
        teamId: 't1',
        connectedAt: 'now',
      })
    },
  )

  assert.deepEqual(calls, [['composio:quickbooks', 's2', 'c2']])
  assert.deepEqual(result, {
    provider: 'composio:quickbooks',
    completed: true,
    login: null,
    teamId: 't1',
    state: 's2',
  })
})

test('an error return still names its attempt', async () => {
  const result = await completePersonalCredentialUrl(
    'cerin://personal-credential?provider=composio:quickbooks&state=s3&error=access_denied',
    never,
  )

  assert.deepEqual(result, { provider: 'composio:quickbooks', error: 'access_denied', state: 's3' })
})

test('accepts exact native ids and namespaced catalog ids only', () => {
  const of = (provider: string) =>
    personalCredentialProviderOf(
      `cerin://personal-credential?provider=${encodeURIComponent(provider)}`,
    )

  for (const ok of ['github', 'linear', 'gmail', 'google-drive', 'google-calendar']) {
    assert.equal(of(ok), ok)
  }
  assert.equal(of('composio:quickbooks'), 'composio:quickbooks')
  assert.equal(of('composio:zoho_books-2'), 'composio:zoho_books-2')
  for (const bad of [
    'quickbooks',
    'Composio:quickbooks',
    'composio:QuickBooks',
    'composio:',
    'composio:../github',
    'composio:a/b',
    'composio:a%2Fb',
    'composio:a.b',
    `composio:${'a'.repeat(101)}`,
    'GitHub',
  ]) {
    assert.equal(of(bad), null, bad)
  }
  // A double-encoded separator stays encoded after one decode and is refused.
  assert.equal(
    personalCredentialProviderOf('cerin://personal-credential?provider=composio%3Aa%252Fb'),
    null,
  )
})
