import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

mock.module('../../api.ts', { namedExports: { api: {} } })
mock.module('../../components/ui/toast.ts', {
  namedExports: { toast: { apiError() {}, error() {}, success() {} } },
})
mock.module('../../lib/query/personalAccessRefresh.ts', {
  namedExports: { refreshPersonalAccess() {} },
})

const { catalogNames, connectionTarget } = await import('./catalog-services.ts')

test('an account listed without a name still finds its catalog entry by toolkit', () => {
  assert.deepEqual(connectionTarget('composio:quickbooks', 'Your personal account', 'quickbooks'), {
    key: null,
    title: 'Your personal account',
    search: 'quickbooks',
    nativePersonal: null,
    catalog: [{ provider: 'composio:quickbooks', name: 'Your personal account' }],
  })
  assert.equal(connectionTarget('composio:quickbooks', 'QuickBooks', null).search, undefined)
})

test('loaded catalog pages name accounts the list returned without one', () => {
  const names = catalogNames([
    { providerId: 'composio:quickbooks', displayName: 'QuickBooks' } as never,
  ])

  assert.equal(names.get('composio:quickbooks'), 'QuickBooks')
})
