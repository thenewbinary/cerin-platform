import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'

const SRC = join(import.meta.dirname, '../../..')

// Inline visuals are for text a bot wrote as its reply. Any other Markdown surface
// (people's posts, bot instructions, decisions, artifacts) must keep the block as code.
test('only a bot reply and an agent post opt in to inline visuals', () => {
  const users = readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.'),
    )
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => readFileSync(path, 'utf8').includes('structuredVisuals'))
    .map((path) => relative(SRC, path))
    .sort()

  assert.deepEqual(users, [
    'components/agent/MessageResponse.tsx',
    'components/agent/panel/AssistantMessage.tsx',
    'components/channels/ChannelPost.tsx',
  ])
  const post = readFileSync(join(SRC, 'components/channels/ChannelPost.tsx'), 'utf8')

  assert.match(post, /structuredVisuals=\{fromAgent\}/)
  assert.match(post, /const fromAgent = sender\.type === 'agent'/)
})
