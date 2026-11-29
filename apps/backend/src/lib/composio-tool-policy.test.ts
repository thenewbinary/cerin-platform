import { describe, expect, test } from 'bun:test'

import {
  canonicalJson,
  classifyComposioTool,
  digestValue,
  redactArguments,
} from './composio-tool-policy'
import liveReads from './test/fixtures/composio-live-policy-reads.json'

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
      policyVersion: '2026-11-29.3',
    })
  })

  test.each(liveReads)(
    '$slug remains a read when live descriptions mention posts, payments, tokens or roles',
    (live) => {
      expect(live.input_parameters).toMatchObject({
        type: 'object',
        properties: expect.any(Object),
      })
      expect(
        classifyComposioTool({
          slug: live.slug,
          name: live.name,
          description: live.description,
          tags: live.tags,
          toolkit: live.toolkit.slug,
          inputParameters: live.input_parameters,
          snapshotValid: true,
        }),
      ).toMatchObject({ riskClass: 'read', availability: 'allowed' })
    },
  )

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

  test.each([
    ['FACEBOOK_SEND_POST', 'publish'],
    ['GMAIL_SEND_EMAIL', 'publish'],
    ['QUICKBOOKS_EXECUTE_ACTION', 'unknown'],
  ])('readOnlyHint cannot hide explicit action %s', (slug, riskClass) => {
    expect(
      classifyComposioTool(
        tool(slug, ['readOnlyHint'], 'Retrieve the latest object and send the requested action'),
      ),
    ).toMatchObject({
      riskClass,
      availability: riskClass === 'publish' ? 'approval_required' : 'server_denied',
    })
  })

  test.each(['QUICKBOOKS_PAY_INVOICE', 'QUICKBOOKS_CAPTURE_PAYMENT'])(
    'readOnlyHint cannot hide money movement in %s',
    (slug) => {
      expect(
        classifyComposioTool(tool(slug, ['readOnlyHint'], 'Get data and pay the invoice')),
      ).toMatchObject({ riskClass: 'money', availability: 'server_denied' })
    },
  )

  test('raw transport or proxy schemas are denied even with read wording', () => {
    expect(
      classifyComposioTool({
        ...tool('QUICKBOOKS_FETCH_DATA', ['readOnlyHint'], 'Fetch arbitrary data'),
        toolkit: 'quickbooks',
        inputParameters: {
          type: 'object',
          title: 'HTTPGetResourceRequest',
          required: ['url', 'method', 'headers'],
          properties: {
            url: { type: 'string' },
            method: { type: 'string' },
            headers: { type: 'object' },
          },
        },
      }),
    ).toMatchObject({
      riskClass: 'unknown',
      availability: 'server_denied',
      denyReasonCode: 'unknown_policy',
    })
  })

  test('raw transport fields are found through schema compositions', () => {
    expect(
      classifyComposioTool({
        ...tool('QUICKBOOKS_FETCH_DATA', ['readOnlyHint']),
        toolkit: 'quickbooks',
        inputParameters: {
          type: 'object',
          anyOf: [
            {
              type: 'object',
              properties: {
                url: { type: 'string' },
                method: { type: 'string' },
              },
            },
          ],
        },
      }),
    ).toMatchObject({
      riskClass: 'unknown',
      availability: 'server_denied',
      denyReasonCode: 'unknown_policy',
    })
  })

  test('a concrete ordinary data read with a normal schema remains allowed', () => {
    expect(
      classifyComposioTool({
        ...tool('QUICKBOOKS_GET_INVOICE', ['readOnlyHint'], 'Get one invoice'),
        toolkit: 'quickbooks',
        inputParameters: { invoiceId: { type: 'string', required: true } },
        snapshotValid: true,
      }),
    ).toMatchObject({ riskClass: 'read', availability: 'allowed' })
  })

  test.each([
    ['QUICKBOOKS_GET_OR_CREATE_INVOICE', 'write', 'approval_required'],
    ['FACEBOOK_GET_AND_SEND_POST', 'publish', 'approval_required'],
    ['QUICKBOOKS_GET_THEN_PAY_INVOICE', 'money', 'server_denied'],
    ['QUICKBOOKS_GET_OR_DELETE_INVOICE', 'destructive', 'server_denied'],
  ])(
    'a linked secondary action in %s keeps its stronger class',
    (slug, riskClass, availability) => {
      expect(classifyComposioTool(tool(slug, ['readOnlyHint']))).toMatchObject({
        riskClass,
        availability,
      })
    },
  )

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
