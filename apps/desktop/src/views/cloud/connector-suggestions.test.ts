import assert from 'node:assert/strict'
import test from 'node:test'

import { connectorSuggestions } from './connector-suggestions.ts'

import type { AddIntegrationKey, CatalogCategory } from '../addIntegrationCatalog'

const item = (key: AddIntegrationKey, name: string) => ({
  key,
  name,
  description: '',
  haystack: `${name} ${key}`.toLowerCase(),
})

const catalog: CatalogCategory[] = [
  {
    id: 'infrastructure',
    title: 'Infrastructure',
    items: [item('hetzner', 'Hetzner Cloud'), item('aws', 'AWS')],
  },
  {
    id: 'source-control',
    title: 'Source control',
    items: [item('gitlab', 'GitLab'), item('github', 'GitHub')],
  },
]

const keys = (items: { key: string }[]) => items.map((i) => i.key)

test('an empty search suggests connectors not yet added, popular first', () => {
  assert.deepEqual(keys(connectorSuggestions(catalog, '  ', new Set())), [
    'github',
    'aws',
    'hetzner',
    'gitlab',
  ])
  assert.deepEqual(keys(connectorSuggestions(catalog, '', new Set(['github']))), [
    'aws',
    'hetzner',
    'gitlab',
  ])
})

test('a typed search lists every match in catalog order, installed ones too', () => {
  assert.deepEqual(keys(connectorSuggestions(catalog, 'Git', new Set(['github']))), [
    'gitlab',
    'github',
  ])
  assert.deepEqual(keys(connectorSuggestions(catalog, 'git hub', new Set())), ['github'])
  assert.deepEqual(keys(connectorSuggestions(catalog, 'nope', new Set())), [])
})

test('an exact catalog service beats eight weaker native matches, and the limit applies after', async () => {
  const { rankedSuggestions } = await import('./connector-suggestions.ts')
  const native = Array.from({ length: 9 }, (_, i) => ({
    key: `native-${i}` as AddIntegrationKey,
    name: `Postmark Tools ${i}`,
    description: '',
    haystack: `postmark tools ${i} post`,
  }))
  const exact = {
    providerId: 'composio:post' as const,
    toolkit: 'post',
    source: 'composio' as const,
    ownership: 'personal' as const,
    displayName: 'Post',
    description: '',
    group: 'social',
    status: 'available',
    statusReasonCode: null,
    statusDetail: null,
    connect: {
      mode: 'managed_oauth',
      action: 'connect',
      conditional: false,
      canAddAnother: false,
      setupUrl: null,
    },
    connectedAccounts: [],
    rank: 1,
    iconKey: null,
  }
  const out = rankedSuggestions('post', { team: native, personal: [], business: [exact] })

  assert.equal(out.length, 8)
  assert.equal(out[0].kind, 'business')
  assert.equal(out[0].key, 'composio:post')
  // Repeated server results list the service once.
  const twice = rankedSuggestions('post', { team: [], personal: [], business: [exact, exact] })

  assert.equal(twice.length, 1)
  // A server match the client cannot explain is kept, after the explainable ones.
  const opaque = { ...exact, providerId: 'composio:zz' as const, displayName: 'Zed' }
  const ranked = rankedSuggestions('post', {
    team: native.slice(0, 2),
    personal: [],
    business: [opaque],
  })

  assert.deepEqual(
    ranked.map((s) => s.key),
    ['native-0', 'native-1', 'composio:zz'],
  )
})
