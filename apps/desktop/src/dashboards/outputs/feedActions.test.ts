import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  approvePrompt,
  draftReplyPrompt,
  editPrompt,
  fixChannelPrompt,
  quickAddPrompt,
  remixHookPrompt,
  stealStructurePrompt,
} from './feedActions.ts'

import type { DashboardFeedItem } from '../schema'

const reel: DashboardFeedItem = {
  id: 'post-7',
  title: 'Three ways we cut onboarding to a minute',
  channel: 'ig',
  format: 'reel',
  status: 'pending_approval',
  scheduledAt: '2026-12-03T15:00:00Z',
  durationSec: 34,
  metrics: { views: 218000 },
  outlierMultiplier: 4.2,
  url: 'https://www.instagram.com/p/7',
}

test('approving names the exact post and asks for scheduling to be reported back', () => {
  const prompt = approvePrompt(reel)

  assert.match(prompt, /^I approve the Instagram reel "Three ways we cut onboarding to a minute"/)
  assert.match(prompt, /item ID "post-7"/)
  assert.match(prompt, /scheduled for 2026-12-03T15:00:00Z/)
  assert.match(prompt, /0:34 long/)
  assert.match(prompt, /scheduled once that succeeds/)
})

test('edit and quick-add leave the prompt open for the person to finish', () => {
  assert.match(editPrompt(reel), /What to change: $/)
  assert.match(quickAddPrompt(new Date(2026, 11, 4)), /Friday, December 4, 2026.*The post: $/)
})

test('a winning post is remixed as a linked draft, with the numbers that made it win', () => {
  const prompt = remixHookPrompt(reel)

  assert.match(prompt, /218K views/)
  assert.match(prompt, /4.2x the channel average/)
  assert.match(prompt, /source https:\/\/www.instagram.com\/p\/7/)
  assert.match(prompt, /linked to this source/)
})

test('a reply is drafted for review, never sent', () => {
  const prompt = draftReplyPrompt({
    id: 'dm-1',
    title: 'Do you ship to Canada?',
    author: '@dana',
    channel: 'x',
    summary: 'Asked twice this week.',
  })

  assert.match(prompt, /by @dana/)
  assert.match(prompt, /Context: Asked twice this week\./)
  assert.match(prompt, /do not send it/)
})

test("a competitor's structure is borrowed, not its words", () => {
  assert.match(stealStructurePrompt(reel), /borrows its structure, not its words/)
})

test('a broken channel asks the Bot to fix it or say what it needs', () => {
  const prompt = fixChannelPrompt({
    id: 'tt',
    label: 'TikTok',
    status: 'error',
    sublabel: 'Token expired',
  })

  assert.match(prompt, /"TikTok" \(item ID "tt"\) is failing: Token expired\./)
})
