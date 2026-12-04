import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'

import { authorizePrompt, geminiAuthFile, runGeminiLogin } from '../image/gemini-login.mjs'

test('authorizePrompt accepts Google OAuth URLs and ignores non-Google URLs', () => {
  assert.equal(
    authorizePrompt(
      'Please visit:\n\nhttps://accounts.google.com/o/oauth2/v2/auth?client_id=abc&state=123\n\nEnter code:',
    ),
    'https://accounts.google.com/o/oauth2/v2/auth?client_id=abc&state=123',
  )
  assert.equal(authorizePrompt('https://evil.example/o/oauth2/v2/auth?x=1'), null)
  assert.equal(authorizePrompt('https://user@accounts.google.com/o/oauth2/v2/auth?x=1 '), null)
  assert.equal(
    authorizePrompt('https://accounts.google.com/o/oauth2/v2/auth?client_id=partial'),
    null,
  )
})

test('runGeminiLogin drives ACP oauth-personal, forwards auth code, and verifies oauth_creds.json', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cerin-gemini-login-'))
  const fakeBin = join(dir, 'fake-gemini.mjs')
  const receivedCodeFile = join(dir, 'received-code.txt')

  writeFileSync(
    fakeBin,
    `#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

if (process.env.GEMINI_FORCE_FILE_STORAGE !== 'true' || process.env.NO_BROWSER !== 'true') {
  process.exit(2)
}
const rl = createInterface({ input: process.stdin })
let waitingCode = false
rl.on('line', (line) => {
  if (waitingCode) {
    writeFileSync(${JSON.stringify(receivedCodeFile)}, line.trim())
    const authDir = join(process.env.HOME, '.gemini')
    mkdirSync(authDir, { recursive: true })
    writeFileSync(join(authDir, 'oauth_creds.json'), JSON.stringify({ access_token: 'tok' }))
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 2, result: {} }) + '\\n')
    process.exit(0)
  }
  const msg = JSON.parse(line)
  if (msg.id === 1 && msg.method === 'initialize') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: 1 } }) + '\\n')
  } else if (msg.id === 2 && msg.method === 'authenticate' && msg.params?.methodId === 'oauth-personal') {
    waitingCode = true
    process.stdout.write('Please visit:\\n\\nhttps://accounts.google.com/o/oauth2/v2/auth?client_id=test&state=ok\\n\\nEnter code: ')
  }
})
`,
  )
  chmodSync(fakeBin, 0o755)

  const frames = []
  const input = new PassThrough()

  try {
    await runGeminiLogin({
      executable: fakeBin,
      home: dir,
      input,
      emit: (frame) => {
        frames.push(frame)
        if (frame.type === 'authorize') input.write('4/0AX-test-auth-code\n')
      },
    })
    assert.deepEqual(frames, [
      {
        type: 'authorize',
        url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=test&state=ok',
      },
      { type: 'authenticated' },
    ])
    assert.equal(readFileSync(receivedCodeFile, 'utf8'), '4/0AX-test-auth-code')
    assert.equal(geminiAuthFile(dir), join(dir, '.gemini', 'oauth_creds.json'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
