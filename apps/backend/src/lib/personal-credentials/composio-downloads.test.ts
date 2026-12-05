import { describe, expect, test } from 'bun:test'

import {
  isAllowedComposioStorageUrl,
  isPrivateOrReservedIp,
  mintComposioAttachmentHandle,
  redeemComposioAttachmentHandle,
} from './composio-downloads'

import type {
  ComposioAttachmentHandleRecord,
  ComposioAttachmentHandleStore,
} from './composio-downloads'

function makeStore() {
  const map = new Map<string, ComposioAttachmentHandleRecord>()
  const store: ComposioAttachmentHandleStore = {
    insertOne: async (doc) => {
      map.set(doc._id, doc)
    },
    findOne: async ({ _id }) => map.get(_id) ?? null,
  }

  return { map, store }
}

const VALID_R2_URL =
  'https://temp.4d4f16c61d89ec64e760039c4ec50717.r2.cloudflarestorage.com/project/files/deck.pptx?X-Amz-Signature=abc'

describe('composio opaque attachment downloads', () => {
  test('validates storage host allowlist and private IP blocks', () => {
    expect(isAllowedComposioStorageUrl(VALID_R2_URL)).not.toBeNull()
    expect(isAllowedComposioStorageUrl('https://evil.example.com/file.pptx')).toBeNull()
    expect(isAllowedComposioStorageUrl('http://bucket.s3.amazonaws.com/file.pptx')).toBeNull()
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true)
    expect(isPrivateOrReservedIp('10.0.0.5')).toBe(true)
    expect(isPrivateOrReservedIp('::1')).toBe(true)
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('fc00::1')).toBe(true)
    expect(isPrivateOrReservedIp('172.64.66.1')).toBe(false)
  })

  test('mints handle only on successful result and enforces owner, session, and credential re-check on redeem', async () => {
    const { store } = makeStore()
    const failed = await mintComposioAttachmentHandle(
      {
        teamId: 'team-1',
        ownerUserId: 'user-1',
        sessionId: 'sess-1',
        provider: 'gmail',
        connectionId: 'conn-1',
        tool: 'GMAIL_GET_ATTACHMENT',
        result: { successful: false, data: { file: { s3url: VALID_R2_URL } } },
      },
      { store: () => store },
    )

    expect(failed).toBeNull()

    const receipt = await mintComposioAttachmentHandle(
      {
        teamId: 'team-1',
        ownerUserId: 'user-1',
        sessionId: 'sess-1',
        provider: 'gmail',
        connectionId: 'conn-1',
        tool: 'GMAIL_GET_ATTACHMENT',
        result: {
          successful: true,
          data: {
            file: {
              s3url: VALID_R2_URL,
              name: 'deck.pptx',
              mimetype: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            },
          },
        },
      },
      { store: () => store },
    )

    expect(receipt).not.toBeNull()
    expect(receipt?.path).toContain('/teams/team-1/composio/downloads/')

    // Cross-session redemption blocked
    await expect(
      redeemComposioAttachmentHandle(
        {
          handleId: receipt!.handleId,
          teamId: 'team-1',
          ownerUserId: 'user-1',
          sessionId: 'sess-OTHER',
          verifyAccess: async () => undefined,
        },
        { store: () => store, resolveHost: async () => [{ address: '172.64.66.1' }] },
      ),
    ).rejects.toThrow('missing or expired')

    // Deselected credential blocked
    await expect(
      redeemComposioAttachmentHandle(
        {
          handleId: receipt!.handleId,
          teamId: 'team-1',
          ownerUserId: 'user-1',
          sessionId: 'sess-1',
          verifyAccess: async () => {
            throw new Error('credential deselected')
          },
        },
        { store: () => store, resolveHost: async () => [{ address: '172.64.66.1' }] },
      ),
    ).rejects.toThrow('credential deselected')

    // Private DNS target blocked
    await expect(
      redeemComposioAttachmentHandle(
        {
          handleId: receipt!.handleId,
          teamId: 'team-1',
          ownerUserId: 'user-1',
          sessionId: 'sess-1',
          verifyAccess: async () => undefined,
        },
        { store: () => store, resolveHost: async () => [{ address: '169.254.169.254' }] },
      ),
    ).rejects.toThrow('not allowed')

    // Chunked oversized body blocked even without Content-Length
    const hugeStream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(64))
        controller.enqueue(new Uint8Array(64))
        controller.close()
      },
    })

    await expect(
      redeemComposioAttachmentHandle(
        {
          handleId: receipt!.handleId,
          teamId: 'team-1',
          ownerUserId: 'user-1',
          sessionId: 'sess-1',
          verifyAccess: async () => undefined,
        },
        {
          store: () => store,
          resolveHost: async () => [{ address: '172.64.66.1' }],
          maxBytes: 100,
          fetchFn: (async () =>
            new Response(hugeStream, { status: 200 })) as unknown as typeof fetch,
        },
      ),
    ).rejects.toThrow('25 MB')

    // Valid redemption returns bytes with redirect: 'error'
    let sawRedirect: string | undefined
    const ok = await redeemComposioAttachmentHandle(
      {
        handleId: receipt!.handleId,
        teamId: 'team-1',
        ownerUserId: 'user-1',
        sessionId: 'sess-1',
        verifyAccess: async () => undefined,
      },
      {
        store: () => store,
        resolveHost: async () => [{ address: '172.64.66.1' }],
        fetchFn: (async (_url: unknown, init?: RequestInit) => {
          sawRedirect = init?.redirect

          return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 })
        }) as typeof fetch,
      },
    )

    expect(sawRedirect).toBe('error')
    expect(ok.fileName).toBe('deck.pptx')
    expect(ok.body.byteLength).toBe(4)
  })
})
