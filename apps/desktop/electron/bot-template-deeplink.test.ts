import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseBotTemplateUrl } from './bot-template-deeplink.ts'

test('reads a pinned template selection without authenticated bindings', () => {
  assert.deepEqual(parseBotTemplateUrl('cerin://bot-template?id=cerin-guide&version=1.0.0'), {
    id: 'cerin-guide',
    version: '1.0.0',
  })
})
test('rejects ambiguous or untrusted links', () => {
  for (const value of [
    'https://bot-template?id=cerin-guide&version=1.0.0',
    'cerin://evil@bot-template?id=cerin-guide&version=1.0.0',
    'cerin://bot-template/other?id=cerin-guide&version=1.0.0',
    'cerin://bot-template?id=cerin-guide&id=other&version=1.0.0',
    'cerin://bot-template?id=../secret&version=1.0.0',
    'cerin://bot-template?id=cerin-guide&version=latest',
    'cerin://bot-template?id=cerin-guide&version=1.0.0&url=https://evil.test',
  ])
    assert.equal(parseBotTemplateUrl(value), null, value)
})
