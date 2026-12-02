import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  addChips,
  isDirty,
  isValidHex,
  mergeExtractedDraft,
  normalizeHex,
  parseChips,
  toDraft,
  toInput,
} from './brandKit.ts'

import type { BusinessContextRecord } from '../../types/business-context.ts'

const saved: BusinessContextRecord = {
  teamId: 'team-1',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-02T00:00:00.000Z',
  companyName: 'Acme',
  tagline: 'Rockets, delivered',
  icp: { audience: 'Coyotes', painPoints: ['Roadrunners'] },
  brandKit: {
    colors: { primary: '#ff5500', palette: ['#000000'] },
    fonts: { heading: 'Inter Display' },
    visualStyle: ['Bold'],
    neverSay: ['synergy'],
  },
  products: [{ id: 'p1', name: 'Rocket skates', price: '$99' }],
}

test('a saved record becomes a draft with every field filled in', () => {
  const draft = toDraft(saved)

  assert.equal(draft.companyName, 'Acme')
  assert.equal(draft.audience, 'Coyotes')
  assert.deepEqual(draft.colors, { primary: '#ff5500', secondary: '', accent: '' })
  assert.equal(draft.headingFont, 'Inter Display')
  assert.equal(draft.bodyFont, '')
  assert.deepEqual(draft.neverSay, ['synergy'])
  assert.deepEqual(toDraft(null).products, [])
})

test('an unchanged draft is not dirty, and an edit is', () => {
  const draft = toDraft(saved)

  assert.equal(isDirty(draft, saved), false)
  assert.equal(isDirty({ ...draft, tagline: 'Rockets, delivered  ' }, saved), false)
  assert.equal(isDirty({ ...draft, tagline: 'Faster rockets' }, saved), true)
  assert.equal(isDirty(toDraft(null), null), false)
})

test('the PUT body trims, drops blanks and keeps the parts the form does not edit', () => {
  const input = toInput(
    {
      ...toDraft(saved),
      companyName: '  Acme Corp ',
      overview: '   ',
      colors: { primary: '#ff5500', secondary: ' ', accent: '#0af' },
      doSay: ['  beep beep ', ''],
      socialHandles: [
        { platform: 'X', handle: '@acme' },
        { platform: ' ', handle: 'nobody' },
      ],
      competitors: [{ name: '  ' }],
    },
    saved,
  )

  assert.equal(input.companyName, 'Acme Corp')
  assert.equal('overview' in input, false)
  assert.deepEqual(input.icp, { audience: 'Coyotes', painPoints: ['Roadrunners'] })
  assert.deepEqual(input.brandKit?.colors, {
    primary: '#ff5500',
    palette: ['#000000'],
    accent: '#0af',
  })
  assert.deepEqual(input.brandKit?.visualStyle, ['Bold'])
  assert.deepEqual(input.brandKit?.doSay, ['beep beep'])
  assert.deepEqual(input.socialHandles, [{ platform: 'X', handle: '@acme' }])
  assert.equal('competitors' in input, false)
  assert.deepEqual(input.products, [{ id: 'p1', name: 'Rocket skates', price: '$99' }])
})

test('a field cleared in the form is sent empty so the saved value goes away', () => {
  const input = toInput({ ...toDraft(saved), companyName: '', products: [] }, saved)

  assert.equal(input.companyName, '')
  assert.deepEqual(input.products, [])
  assert.equal('tagline' in toInput(toDraft(null), null), false)
})

test('clearing the last ICP or brand kit value sends an empty object so $set clears it', () => {
  const record: BusinessContextRecord = {
    teamId: 'team-1',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-02T00:00:00.000Z',
    icp: { audience: 'Coyotes' },
    brandKit: { neverSay: ['synergy'] },
  }
  const input = toInput({ ...toDraft(record), audience: ' ', neverSay: [] }, record)

  assert.deepEqual(input.icp, {})
  assert.deepEqual(input.brandKit, {})
  assert.equal(isDirty({ ...toDraft(record), audience: '' }, record), true)
  assert.equal('icp' in toInput(toDraft(null), null), false)
  assert.equal('brandKit' in toInput(toDraft(null), null), false)
})

test('extraction fills the blanks and keeps what the user already typed', () => {
  const current = {
    ...toDraft(saved),
    tagline: 'Unsaved tagline',
    toneOfVoice: ['Dry'],
    colors: { primary: '', secondary: '#111111', accent: '' },
  }
  const merged = mergeExtractedDraft(current, {
    companyName: 'Acme Rockets',
    websiteUrl: 'https://acme.test',
    tagline: 'From the site',
    overview: 'We make rockets.',
    icp: { audience: 'Everyone' },
    brandKit: {
      colors: { primary: '#ff0000', secondary: '#222222', accent: '#00ff00' },
      toneOfVoice: ['Loud'],
      doSay: ['Beep beep'],
    },
    socialHandles: [{ platform: 'X', handle: '@acme' }],
  })

  assert.equal(merged.companyName, 'Acme')
  assert.equal(merged.tagline, 'Unsaved tagline')
  assert.equal(merged.audience, 'Coyotes')
  assert.deepEqual(merged.neverSay, ['synergy'])
  assert.deepEqual(merged.toneOfVoice, ['Dry'])
  assert.equal(merged.overview, 'We make rockets.')
  assert.equal(merged.websiteUrl, 'https://acme.test')
  assert.deepEqual(merged.doSay, ['Beep beep'])
  assert.deepEqual(merged.socialHandles, [{ platform: 'X', handle: '@acme' }])
  assert.deepEqual(merged.colors, { primary: '#ff0000', secondary: '#111111', accent: '#00ff00' })
  assert.equal(current.colors.primary, '', 'the current draft is not mutated')
})

test('the PUT body respects the backend limits', () => {
  const long = 'x'.repeat(300)
  const input = toInput(
    {
      ...toDraft(null),
      companyName: long,
      toneOfVoice: Array.from({ length: 20 }, (_, i) => `tone ${String(i)}`),
    },
    null,
  )

  assert.equal(input.companyName?.length, 160)
  assert.equal(input.brandKit?.toneOfVoice?.length, 12)
})

test('chips split on commas and new lines, trimmed and without repeats', () => {
  assert.deepEqual(parseChips('bold, warm\nWarm,  , plain '), ['bold', 'warm', 'plain'])
  assert.deepEqual(addChips(['bold'], 'Bold, calm', { items: 2, length: 80 }), ['bold', 'calm'])
  assert.deepEqual(addChips(['a', 'b'], 'c', { items: 2, length: 80 }), ['a', 'b'])
  assert.deepEqual(parseChips('abcdef', 3), ['abc'])
})

test('hex colors normalize to lower-case #rrggbb', () => {
  assert.equal(normalizeHex('#FF5500'), '#ff5500')
  assert.equal(normalizeHex(' 0af '), '#00aaff')
  assert.equal(normalizeHex('#12345'), null)
  assert.equal(normalizeHex('rgb(0,0,0)'), null)
  assert.equal(isValidHex('abc'), true)
  assert.equal(isValidHex(''), false)
})
