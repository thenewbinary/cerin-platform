import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

import {
  BOT_AVATARS,
  BOT_AVATAR_CHOICES,
  DEFAULT_BOT_AVATAR_COUNT,
  botAvatarLabel,
  botAvatarName,
  botAvatarUrl,
  derivedBotAvatar,
} from './botAvatars.ts'

const PUBLIC = new URL('../../public/bot-avatars/', import.meta.url)

test('the catalog is exactly the 29 shipped 512px PNG sprites, and nothing else ships', () => {
  assert.equal(new Set(BOT_AVATARS).size, 29)
  assert.equal(DEFAULT_BOT_AVATAR_COUNT, 29)
  assert.deepEqual(readdirSync(PUBLIC).sort(), [...BOT_AVATARS].sort())
  for (const file of BOT_AVATARS) {
    const png = readFileSync(new URL(file, PUBLIC))

    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], file)
    assert.equal(png.readUInt32BE(16), 512, file)
    assert.equal(png.readUInt32BE(20), 512, file)
  }
})

test('Agent identities resolve consistently across every sprite', () => {
  const seen = new Set<string>()

  for (let i = 0; i < 1000; i++) {
    const id = `agent-${String(i)}`
    const url = botAvatarUrl(id)

    assert.equal(url, botAvatarUrl(id))
    assert.ok(BOT_AVATARS.includes(derivedBotAvatar(id)))
    seen.add(url)
  }
  assert.equal(seen.size, DEFAULT_BOT_AVATAR_COUNT)
})

test('the picker offers every sprite once, in catalog order', () => {
  assert.deepEqual(BOT_AVATAR_CHOICES, BOT_AVATARS)
  assert.equal(BOT_AVATAR_CHOICES[0], '30-ops.png')
  assert.equal(BOT_AVATAR_CHOICES.at(-1), '58-comms.png')
})

test('a picked sprite wins; a retired character or unknown name falls back to the ID', () => {
  assert.equal(botAvatarUrl('any-agent', '35-research'), '/bot-avatars/35-research.png')
  assert.equal(botAvatarUrl('any-agent', '58-comms'), '/bot-avatars/58-comms.png')
  // Bots saved with a retired vector character keep a valid face.
  assert.equal(botAvatarUrl('any-agent', '05-rembrandt'), botAvatarUrl('any-agent'))
  assert.equal(botAvatarUrl('any-agent', '99-from-the-future'), botAvatarUrl('any-agent'))
  assert.equal(botAvatarUrl('any-agent', null), botAvatarUrl('any-agent'))
  for (const file of BOT_AVATARS) assert.match(botAvatarName(file), /^\d{2}-[a-z0-9-]{1,40}$/)
  assert.equal(botAvatarName('30-ops.png'), '30-ops')
})

test('labels are sentence case, with acronyms kept', () => {
  assert.deepEqual(BOT_AVATARS.slice(0, 6).map(botAvatarLabel), [
    'Ops',
    'Finance',
    'Marketing',
    'Product',
    'Assistant',
    'Research',
  ])
  assert.equal(botAvatarLabel('47-devops.png'), 'DevOps')
  assert.equal(botAvatarLabel('48-qa.png'), 'QA')
  assert.equal(botAvatarLabel('52-partnerships.png'), 'Partnerships')
})
