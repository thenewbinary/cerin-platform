// Explicit Electron integration check. Run through Electron with
// CERIN_BROWSER_SESSION_ROOT under the task root; phase=create then phase=verify.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { backup, DatabaseSync } = require('node:sqlite')
const { app, session } = require('electron')

const root = process.env.CERIN_BROWSER_SESSION_ROOT
const phase = process.env.CERIN_BROWSER_SESSION_PHASE || 'create'
const expectedRoot = '/Volumes/Lexar/tmpw/cerin-browser-avatars-20261130/'

if (!root || !path.resolve(root).startsWith(expectedRoot))
  throw new Error('CERIN_BROWSER_SESSION_ROOT must be under the task root')
app.setPath('userData', root)

const A = 'persist:cerin-browser-11111111-1111-4111-8111-111111111111'
const B = 'persist:cerin-browser-22222222-2222-4222-8222-222222222222'
const origin = 'http://127.0.0.1:43123/'

async function main() {
  await app.whenReady()
  fs.mkdirSync(root, { recursive: true })
  const source = new DatabaseSync(':memory:')
  const snapshot = path.join(root, 'sqlite-smoke.db')

  source.exec('CREATE TABLE value(amount INTEGER); INSERT INTO value VALUES(13644473600000000);')
  await backup(source, snapshot)
  source.close()
  const copy = new DatabaseSync(snapshot, { readOnly: true, readBigInts: true })

  try {
    const row = copy.prepare('SELECT amount FROM value').get()

    assert.equal(typeof row.amount, 'bigint')
  } finally {
    copy.close()
  }
  const partitions = {
    A: session.fromPartition(A),
    B: session.fromPartition(B),
    legacy: session.fromPartition('persist:browser'),
  }
  const storage = Object.fromEntries(
    Object.entries(partitions).map(([name, browser]) => [name, browser.getStoragePath()]),
  )

  for (const browser of Object.values(partitions)) assert.equal(browser.isPersistent(), true)
  assert.equal(new Set(Object.values(storage)).size, 3)

  if (phase === 'create') {
    for (const [name, browser] of Object.entries(partitions))
      await browser.cookies.set({
        url: origin,
        name: 'identity',
        value: name.toLowerCase(),
        path: '/',
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        expirationDate: 2_000_000_000,
      })
  }

  const result = {}
  for (const [name, browser] of Object.entries(partitions)) {
    const cookies = await browser.cookies.get({ url: origin, name: 'identity' })

    assert.equal(cookies.length, 1, `${name} cookie count`)
    assert.equal(cookies[0].value, name.toLowerCase(), `${name} cookie value`)
    assert.equal(cookies[0].hostOnly, true, `${name} host-only`)
    result[name] = { cookie: cookies[0].value, storage: storage[name] }
    await browser.cookies.flushStore()
  }

  console.log(
    JSON.stringify({
      ok: true,
      phase,
      node: process.versions.node,
      partitions: { A, B, legacy: 'persist:browser' },
      result,
    }),
  )
  app.quit()
}

main().catch((error) => {
  console.error(error)
  app.exit(1)
})
