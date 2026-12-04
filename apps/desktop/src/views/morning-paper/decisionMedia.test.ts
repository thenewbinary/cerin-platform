import assert from 'node:assert/strict'
import test from 'node:test'

import {
  decisionCategoryLabel,
  extractDecisionMedia,
  previewDecisionBody,
  quickDecisionChoices,
  typedDecision,
} from './decisionMedia.ts'

import type { AgentInputRequest } from '../../api/agent-input-request.ts'

test('HTTPS pictures and clips are found, labelled and ordered as the draft names them', () => {
  assert.deepEqual(
    extractDecisionMedia(
      'Cover: ![Launch cover](https://cdn.example.com/launch/cover) and the cut https://cdn.example.com/out/reel%20v2.mp4?sig=1.',
    ),
    [
      { kind: 'image', url: 'https://cdn.example.com/launch/cover', label: 'Launch cover' },
      {
        kind: 'video',
        url: 'https://cdn.example.com/out/reel%20v2.mp4?sig=1',
        label: 'reel v2.mp4',
      },
    ],
  )
  assert.deepEqual(extractDecisionMedia('Thumb: https://cdn.example.com/a/thumb.WEBP'), [
    { kind: 'image', url: 'https://cdn.example.com/a/thumb.WEBP', label: 'thumb.WEBP' },
  ])
})

test('plain HTTP, pages and other files are never media', () => {
  assert.deepEqual(
    extractDecisionMedia(
      'See http://cdn.example.com/a.png, https://example.com/post and ![x](http://cdn.example.com/b.png) or notes.pdf',
    ),
    [],
  )
  assert.deepEqual(extractDecisionMedia(undefined), [])
})

test('workspace paths become named media, never URLs, and a URL is not read again as a path', () => {
  assert.deepEqual(
    extractDecisionMedia(
      'Asset: `/workspace/out/reel.mp4`, banner at ./assets/banner.png, hosted https://cdn.example.com/x/banner.png',
    ),
    [
      { kind: 'video', path: '/workspace/out/reel.mp4', label: 'reel.mp4' },
      { kind: 'image', path: './assets/banner.png', label: 'banner.png' },
    ],
  )
  assert.deepEqual(extractDecisionMedia('Rendered `teaser.mov`.'), [
    { kind: 'video', path: 'teaser.mov', label: 'teaser.mov' },
  ])
})

test('the same media twice is listed once, and at most two are kept', () => {
  assert.deepEqual(
    extractDecisionMedia(
      '/workspace/a.png then `/workspace/a.png` then /workspace/b.gif and /workspace/c.webm',
    ).map((media) => ('path' in media ? media.path : media.url)),
    ['/workspace/a.png', '/workspace/b.gif'],
  )
})

test('the preview reads as plain text', () => {
  assert.equal(
    previewDecisionBody(
      '## Draft\n- **Caption:** Ship _today_ ![cover](https://cdn.example.com/c.png)\n> See [the post](https://x.com/p) at `/workspace/out/reel_v2.mp4`',
    ),
    'Draft Caption: Ship today See the post at /workspace/out/reel_v2.mp4',
  )
  assert.equal(previewDecisionBody('**  **'), null)
  assert.equal(previewDecisionBody(undefined), null)
})

test('quick choices are the question’s own options, up to three', () => {
  const request = (extra: Partial<AgentInputRequest>) =>
    ({
      id: 'req-1',
      category: 'approval',
      question: 'Post the reel?',
      askedAt: '2026-12-01T12:00:00Z',
      ...extra,
    }) as AgentInputRequest

  assert.deepEqual(
    quickDecisionChoices(request({ options: ['Approve', 'Edit', 'Skip', 'Later'] })),
    ['Approve', 'Edit', 'Skip'],
  )
  assert.deepEqual(quickDecisionChoices(request({ category: 'preference' })), [])
  // An open question, or options beside words, take a typed answer; a credential's value never does.
  assert.equal(typedDecision(request({ category: 'question' })), true)
  assert.equal(typedDecision(request({ options: ['Approve', 'Edit'] })), true)
  assert.equal(typedDecision(request({ category: 'credential' })), false)
})

test('categories carry their badge', () => {
  assert.equal(decisionCategoryLabel('approval'), 'Approval')
  assert.equal(decisionCategoryLabel('integration'), 'Connect')
  assert.equal(decisionCategoryLabel('computer'), 'Computer')
  assert.equal(decisionCategoryLabel('credential'), 'Credential')
  assert.equal(decisionCategoryLabel('preference'), null)
})
