import { describe, expect, test } from 'bun:test'

import {
  canonicalJson,
  classifyComposioTool,
  digestValue,
  redactArguments,
} from './composio-tool-policy'

const tool = (slug: string, tags: string[], description = '') => ({
  slug,
  name: slug.replaceAll('_', ' '),
  description,
  tags,
})

describe('Composio business tool policy', () => {
  test('read semantics corroborate readOnlyHint before allowing a read', () => {
    expect(classifyComposioTool(tool('QUICKBOOKS_GET_INVOICE', ['readOnlyHint']))).toMatchObject({
      riskClass: 'read',
      availability: 'allowed',
      policyVersion: '2026-11-29.1',
    })
  })

  test('readOnlyHint alone is not enough to allow execution', () => {
    expect(classifyComposioTool(tool('UNKNOWN_OPERATION', ['readOnlyHint']))).toMatchObject({
      riskClass: 'unknown',
      availability: 'server_denied',
    })
  })

  test('conflicting write evidence beats readOnlyHint', () => {
    expect(
      classifyComposioTool(tool('QUICKBOOKS_CREATE_INVOICE', ['readOnlyHint', 'createHint'])),
    ).toMatchObject({ riskClass: 'write', availability: 'approval_required' })
  })

  test.each([
    ['PLAID_CREATE_TRANSFER', ['createHint'], 'money'],
    ['PLAID_CREATE_PAYMENT', ['createHint'], 'money'],
    ['FACEBOOK_DELETE_POST', ['destructiveHint'], 'destructive'],
    ['QUICKBOOKS_EXPORT_CREDENTIALS', ['readOnlyHint'], 'credential_export'],
    ['SLACK_CHANGE_PERMISSIONS', ['updateHint'], 'permission_change'],
  ])('%s is hard denied', (slug, tags, riskClass) => {
    expect(classifyComposioTool(tool(slug, tags))).toMatchObject({
      riskClass,
      availability: 'server_denied',
    })
  })

  test('publication requires exact approval', () => {
    expect(classifyComposioTool(tool('FACEBOOK_CREATE_POST', ['createHint']))).toMatchObject({
      riskClass: 'publish',
      availability: 'approval_required',
    })
  })

  test('missing or contradictory metadata fails closed as unknown', () => {
    expect(classifyComposioTool(tool('NEW_TOOL', []))).toMatchObject({
      riskClass: 'unknown',
      availability: 'server_denied',
      denyReasonCode: 'unknown_policy',
    })
  })

  test('canonical arguments and redaction are stable', () => {
    expect(canonicalJson({ b: 2, a: { z: 1, y: 2 } })).toBe('{"a":{"y":2,"z":1},"b":2}')
    expect(digestValue({ b: 2, a: 1 })).toBe(digestValue({ a: 1, b: 2 }))
    expect(redactArguments({ amount: 10, apiKey: 'secret', nested: { password: 'pw' } })).toEqual({
      amount: 10,
      apiKey: '[redacted]',
      nested: { password: '[redacted]' },
    })
  })
})
