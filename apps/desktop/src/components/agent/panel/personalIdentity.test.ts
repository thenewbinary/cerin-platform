import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  personalIdentityRow,
  personalRows,
  setAllPersonal,
  setPersonalIdentity,
  setPersonalOnly,
  teamIdentityOf,
} from './personalIdentity.ts'

import { EMPTY_CREDENTIAL_OPTIONS } from './constants.ts'
import { defaultCredentialAccess } from './credentialAccess.ts'

import type { AgentCredentialOptions } from '../../../api'

import type { AgentCredentialSelection } from '../../../api'

// Only teamIdentity matters here; the access lists are untouched.
const emptyCredentialAccess = () => ({ githubInstallationIds: ['i1'] }) as AgentCredentialSelection

const github = {
  id: 'g1',
  provider: 'github' as const,
  login: 'fong',
  workspaceName: null,
  connectedAt: 'x',
}
const linear = {
  provider: 'linear' as const,
  login: 'fong',
  workspaceName: 'Zeabur',
  connectedAt: 'x',
}

describe('personal identity row', () => {
  test('a connected provider is ticked by default', () => {
    assert.deepEqual(personalIdentityRow('github', [github], emptyCredentialAccess()), {
      provider: 'github',
      label: 'Team connection acts as you (fong)',
      checked: true,
    })
  })

  test('unticking puts the provider in teamIdentity, ticking removes it', () => {
    const team = setPersonalIdentity(emptyCredentialAccess(), 'linear', false)

    assert.deepEqual(team.teamIdentity, ['linear'])
    const row = personalIdentityRow('linear', [linear], team)

    assert.equal(row?.checked, false)
    assert.deepEqual(setPersonalIdentity(team, 'linear', true).teamIdentity, [])
  })

  test('a provider the member has not connected has no row', () => {
    assert.equal(personalIdentityRow('linear', [github], emptyCredentialAccess()), null)
  })
})

describe('own credential without a team binding', () => {
  const own = [
    { provider: 'github' as const, login: 'fong' },
    { provider: 'linear' as const, login: 'fong' },
  ]
  const options = (github: number, linear: number) =>
    ({
      personalCredentials: own,
      githubInstallations: Array.from({ length: github }, () => ({})),
      linearWorkspaces: Array.from({ length: linear }, () => ({})),
    }) as unknown as AgentCredentialOptions

  test('a Google credential is one own row, never an identity row', () => {
    const google = {
      personalCredentials: [{ provider: 'google-calendar' as const, login: 'fong@example.com' }],
      githubInstallations: [{}],
      linearWorkspaces: [{}],
    } as unknown as AgentCredentialOptions
    const value = { ...emptyCredentialAccess(), personalCredentialIds: ['google-calendar'] }

    assert.deepEqual(personalRows(google, value as AgentCredentialSelection), [
      { provider: 'google-calendar', identity: false, checked: true },
    ])
    assert.deepEqual(
      setPersonalOnly(value as AgentCredentialSelection, 'google-calendar', false)
        .personalCredentialIds,
      [],
    )
  })

  test('every drawn own row is counted: the credential, and the identity under a binding', () => {
    const rows = personalRows(options(1, 0), {
      ...emptyCredentialAccess(),
      personalCredentialIds: ['linear'],
    })

    assert.deepEqual(rows, [
      { provider: 'github', identity: false, checked: false },
      { provider: 'github', identity: true, checked: true },
      { provider: 'linear', identity: false, checked: true },
    ])
    assert.deepEqual(
      personalRows(options(1, 0), { ...emptyCredentialAccess(), teamIdentity: ['github'] }).map(
        (row) => row.checked,
      ),
      [false, false, false],
    )
  })

  test('Select all ticks every own row and Clear all unticks them', () => {
    const rows = personalRows(options(1, 0), emptyCredentialAccess())

    assert.deepEqual(setAllPersonal(emptyCredentialAccess(), rows, true), {
      teamIdentity: [],
      personalCredentialIds: ['github', 'linear'],
    })
    assert.deepEqual(setAllPersonal(emptyCredentialAccess(), rows, false), {
      teamIdentity: ['github'],
      personalCredentialIds: [],
    })
  })

  // The backend keeps the stored value for any key a selection omits, so an
  // emptied teamIdentity must be sent as [] or "act as me" never takes effect.
  test('Select all sends an empty teamIdentity instead of omitting it', () => {
    const value = { ...emptyCredentialAccess(), teamIdentity: ['github' as const] }
    const selected = setAllPersonal(value, personalRows(options(1, 0), value), true)

    assert.deepEqual(selected.teamIdentity, [])
    assert.deepEqual(teamIdentityOf(selected).teamIdentity, [])
  })

  // #1928: with the team's binding already acting as the member, Select all left
  // "You (login) · Personal" unticked while the badge read N/N.
  test('under a binding, Select all ticks the own credential too', () => {
    for (const provider of ['github', 'linear'] as const) {
      const bound = provider === 'github' ? options(1, 0) : options(0, 1)
      const value = emptyCredentialAccess()
      const selected = { ...value, ...setAllPersonal(value, personalRows(bound, value), true) }

      assert.deepEqual(selected.personalCredentialIds?.sort(), ['github', 'linear'])
      assert.ok(personalRows(bound, selected).every((row) => row.checked))
      assert.deepEqual(
        setAllPersonal(selected, personalRows(bound, selected), false).personalCredentialIds,
        [],
      )
    }
  })

  test('opting in or out of the own credential never touches teamIdentity', () => {
    for (const provider of ['github', 'linear'] as const) {
      for (const teamIdentity of [undefined, [provider]]) {
        const value = { ...emptyCredentialAccess(), ...(teamIdentity ? { teamIdentity } : {}) }
        const ticked = setPersonalOnly(value, provider, true)

        assert.deepEqual(ticked.personalCredentialIds, [provider])
        assert.deepEqual(ticked.teamIdentity, value.teamIdentity)
        assert.deepEqual(setPersonalOnly(ticked, provider, false).teamIdentity, value.teamIdentity)
      }
    }
  })

  // Like every connector (#3743): a new chat starts with the member's own credentials ticked.
  test("a new chat's default selection includes the member's own credentials", () => {
    const loaded = {
      ...EMPTY_CREDENTIAL_OPTIONS,
      personalCredentials: [...own, { provider: 'gmail' as const, login: 'fong@example.com' }],
    } as AgentCredentialOptions

    assert.deepEqual(defaultCredentialAccess(loaded).personalCredentialIds, [
      'github',
      'linear',
      'gmail',
    ])
  })

  test('ticking adds the provider and unticking removes only it', () => {
    const ticked = setPersonalOnly(
      setPersonalOnly(emptyCredentialAccess(), 'github', true),
      'linear',
      true,
    )

    assert.deepEqual(ticked.personalCredentialIds, ['github', 'linear'])
    assert.deepEqual(setPersonalOnly(ticked, 'github', false).personalCredentialIds, ['linear'])
    assert.deepEqual(ticked.githubInstallationIds, ['i1'])
  })

  test('carried through normalize and prune like teamIdentity', () => {
    assert.deepEqual(teamIdentityOf({ personalCredentialIds: ['linear'] }), {
      personalCredentialIds: ['linear'],
    })
    assert.deepEqual(teamIdentityOf({ personalCredentialIds: [] }), { personalCredentialIds: [] })
  })
})

describe('catalog providers in the access selector', () => {
  const options = (personalCredentials: AgentCredentialOptions['personalCredentials']) =>
    ({ ...EMPTY_CREDENTIAL_OPTIONS, personalCredentials }) as AgentCredentialOptions

  test('two accounts of one provider are one row, counted once, under both option shapes', async () => {
    const { ownProviders } = await import('./personalIdentity.ts')
    // Older backends: one entry per account.
    const perAccount = options([
      { provider: 'composio:quickbooks', login: 'a@example.com', name: 'QuickBooks' },
      { provider: 'composio:quickbooks', login: null, name: 'QuickBooks' },
      { provider: 'composio:notion', login: 'me', name: 'Notion' },
    ])
    // The contract: one entry per provider with a count.
    const perProvider = options([
      {
        provider: 'composio:quickbooks',
        login: 'a@example.com',
        name: 'QuickBooks',
        accountCount: 2,
        connectedAccountIds: ['c1', 'c2'],
      },
      { provider: 'composio:notion', login: 'me', name: 'Notion', accountCount: 1 },
    ])

    for (const shape of [perAccount, perProvider]) {
      const rows = ownProviders(shape)

      assert.deepEqual(
        rows.map((row) => [row.provider, row.accountCount]),
        [
          ['composio:quickbooks', 2],
          ['composio:notion', 1],
        ],
      )
      assert.equal(rows[0].name, 'QuickBooks')
      assert.equal(personalRows(shape, emptyCredentialAccess()).length, 2)
    }
  })

  test('native Notion and the catalog Notion stay separate choices', async () => {
    const { ownProviders } = await import('./personalIdentity.ts')
    const rows = ownProviders(
      options([
        { provider: 'composio:notion', login: 'me', name: 'Notion' },
        { provider: 'github', login: 'fong' },
      ]),
    )

    assert.deepEqual(
      rows.map((row) => row.provider),
      ['composio:notion', 'github'],
    )
  })

  test('Select all, Clear all and a save round trip keep one id per provider', async () => {
    const { allCredentialAccess, credentialSelectionSignature, normalizeCredentialAccess } =
      await import('./credentialAccess.ts')
    const shape = options([
      { provider: 'composio:quickbooks', login: 'a', name: 'QuickBooks' },
      { provider: 'composio:quickbooks', login: 'b', name: 'QuickBooks' },
      { provider: 'gmail', login: 'me@example.com' },
    ])

    assert.deepEqual(allCredentialAccess(shape).personalCredentialIds, [
      'composio:quickbooks',
      'gmail',
    ])
    const rows = personalRows(shape, emptyCredentialAccess())

    assert.deepEqual(setAllPersonal(emptyCredentialAccess(), rows, true).personalCredentialIds, [
      'composio:quickbooks',
      'gmail',
    ])
    assert.deepEqual(setAllPersonal(emptyCredentialAccess(), rows, false).personalCredentialIds, [])

    const narrow = setPersonalOnly(emptyCredentialAccess(), 'composio:quickbooks', true)
    const saved = JSON.parse(JSON.stringify(narrow)) as AgentCredentialSelection
    const reloaded = normalizeCredentialAccess(saved)

    assert.deepEqual(reloaded.personalCredentialIds, ['composio:quickbooks'])
    assert.equal(
      credentialSelectionSignature(reloaded),
      credentialSelectionSignature(normalizeCredentialAccess(narrow)),
    )
  })

  test('a newly connected provider does not widen an explicit narrow selection', async () => {
    const { reconcileStoredCredentialAccess } = await import('./credentialAccess.ts')
    const stored = setPersonalOnly(emptyCredentialAccess(), 'composio:quickbooks', true)
    const after = reconcileStoredCredentialAccess(
      stored,
      options([
        { provider: 'composio:quickbooks', login: 'a', name: 'QuickBooks' },
        { provider: 'composio:xero', login: 'b', name: 'Xero' },
      ]),
    )

    assert.deepEqual(after.personalCredentialIds, ['composio:quickbooks'])
    assert.equal(after.allCredentials, undefined)
  })

  test('options that failed to load never prune a stored provider away', async () => {
    const { reconcileStoredCredentialAccess } = await import('./credentialAccess.ts')
    const stored = setPersonalOnly(emptyCredentialAccess(), 'composio:quickbooks', true)

    assert.deepEqual(
      reconcileStoredCredentialAccess(stored, EMPTY_CREDENTIAL_OPTIONS).personalCredentialIds,
      ['composio:quickbooks'],
    )
  })
})
