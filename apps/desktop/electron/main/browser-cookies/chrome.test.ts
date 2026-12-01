import assert from 'node:assert/strict'
import { createCipheriv, createHash, pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before as beforeAll, test } from 'node:test'

import { discoverChromeProfiles, readChromeCookies } from './chrome.ts'
import { CookieImportError } from './types.ts'

const root = mkdtempSync(path.join(tmpdir(), 'chrome-'))
const profileDir = 'Profile 1'
const password = randomBytes(32).toString('base64url')
const platform = Object.getOwnPropertyDescriptor(process, 'platform')

if (!platform) throw new Error('process.platform must be a configurable property')

after(() => rmSync(root, { recursive: true, force: true }))

// chrome.ts implements Chrome's macOS profile and Keychain contract and rejects
// other platforms. Exercise that contract on every CI host by presenting darwin.
beforeAll(() => Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' }))
after(() => Object.defineProperty(process, 'platform', platform))

function makeChrome(homeDir: string) {
  mkdirSync(path.join(homeDir, 'Library', 'Application Support', 'Google', 'Chrome', profileDir), {
    recursive: true,
  })
  writeFileSync(
    path.join(homeDir, 'Library', 'Application Support', 'Google', 'Chrome', 'Local State'),
    JSON.stringify({ profile: { info_cache: { [profileDir]: { name: 'Synthetic' } } } }),
  )
}

function key(value: string) {
  return pbkdf2Sync(Buffer.from(value, 'utf8'), 'saltysalt', 1003, 16, 'sha1')
}

function encrypted(host: string, value: string, passwordValue = password) {
  const prefix = createHash('sha256').update(host, 'utf8').digest()
  // Chromium's macOS v10 cookie format requires legacy AES-CBC; this is a synthetic fixture.
  // eslint-disable-next-line sonarjs/encryption-secure-mode
  const cipher = createCipheriv('aes-128-cbc', key(passwordValue), Buffer.from(' '.repeat(16)))
  const plain = Buffer.concat([prefix, Buffer.from(value, 'utf8')])

  try {
    return Buffer.concat([Buffer.from('v10'), cipher.update(plain), cipher.final()])
  } finally {
    plain.fill(0)
  }
}

function database(
  dbPath: string,
  options: {
    version?: number
    host?: string
    value?: string
    encryptedValue?: Uint8Array
    topFrameSiteKey?: string
    hasCrossSiteAncestor?: number
  },
) {
  rmSync(dbPath, { force: true })
  const database = new DatabaseSync(dbPath)

  try {
    database.exec(
      'CREATE TABLE meta(key TEXT NOT NULL PRIMARY KEY, value TEXT NOT NULL);' +
        "INSERT INTO meta(key, value) VALUES('version', '24'),('last_compatible_version', '24');" +
        'CREATE TABLE cookies(' +
        'creation_utc INTEGER NOT NULL, host_key TEXT NOT NULL, top_frame_site_key TEXT NOT NULL,' +
        'name TEXT NOT NULL, value TEXT NOT NULL, encrypted_value BLOB NOT NULL, path TEXT NOT NULL,' +
        'expires_utc INTEGER NOT NULL, is_secure INTEGER NOT NULL, is_httponly INTEGER NOT NULL,' +
        'last_access_utc INTEGER NOT NULL, has_expires INTEGER NOT NULL, is_persistent INTEGER NOT NULL,' +
        'priority INTEGER NOT NULL, samesite INTEGER NOT NULL, source_scheme INTEGER NOT NULL,' +
        'source_port INTEGER NOT NULL, last_update_utc INTEGER NOT NULL, source_type INTEGER NOT NULL,' +
        'has_cross_site_ancestor INTEGER NOT NULL);',
    )
    if (options.version !== undefined)
      database.prepare("UPDATE meta SET value=? WHERE key='version'").run(options.version)
    const host = options.host ?? 'auth.example.com'

    database
      .prepare('INSERT INTO cookies VALUES(0,?,?,?,?,?,?,?,?,?,0,1,1,1,2,2,443,0,1,?)')
      .run(
        host,
        options.topFrameSiteKey ?? '',
        'session',
        '',
        options.encryptedValue ?? encrypted(host, options.value ?? 'secret'),
        '/',
        (2_000_000_000 + 11_644_473_600) * 1_000_000,
        1,
        1,
        options.hasCrossSiteAncestor ?? 1,
      )
  } finally {
    database.close()
  }

  return dbPath
}

test('Chrome discovery exposes opaque IDs and labels without cookie data', async () => {
  const otherHome = path.join(root, 'discovery')

  makeChrome(otherHome)
  const candidates = await discoverChromeProfiles(otherHome)

  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].label, 'Synthetic')
  assert.match(candidates[0].id, /^[0-9a-f]{32}$/u)
  assert.equal(candidates[0].directory, profileDir)
})

test('Chrome v24 empty top frame with serialized ancestor bit 1 decrypts and stays unpartitioned', async () => {
  const testHome = path.join(root, 'valid')
  const testChrome = path.join(testHome, 'Library', 'Application Support', 'Google', 'Chrome')

  makeChrome(testHome)
  const dbPath = path.join(testChrome, profileDir, 'Cookies')

  mkdirSync(path.dirname(dbPath), { recursive: true })
  const original = database(dbPath, { host: 'auth.example.com', value: 'secret' })
  const before = readFileSync(original)
  const [candidate] = await discoverChromeProfiles(testHome)
  const importRoot = path.join(root, 'valid-imports')
  let keyCalls = 0
  const parsed = await readChromeCookies(
    candidate,
    importRoot,
    async () => {
      keyCalls += 1

      return password
    },
    testHome,
  )

  assert.equal(keyCalls, 1)
  assert.equal(parsed.cookies.length, 1)
  assert.equal(parsed.cookies[0].name, 'session')
  assert.equal(parsed.cookies[0].value, 'secret')
  assert.equal(parsed.cookies[0].hostOnly, true)
  assert.equal(readFileSync(original).equals(before), true)
  assert.deepEqual(readdirSync(importRoot), [])
})

test('Chrome wrong host hash and unsupported versions or partitions fail before destination cookies', async () => {
  const cases: {
    label: string
    setup: (db: string) => void
    expected: 'source-permission-denied' | 'source-unsupported'
  }[] = [
    {
      label: 'wrong host hash',
      setup: (db) => {
        const database = new DatabaseSync(db)

        try {
          database
            .prepare('UPDATE cookies SET encrypted_value=? WHERE name=?')
            .run(new Uint8Array(encrypted('other.example.com', 'secret')), 'session')
        } finally {
          database.close()
        }
      },
      expected: 'source-permission-denied',
    },
    {
      label: 'future database',
      setup: (db) => {
        const database = new DatabaseSync(db)

        try {
          database.prepare("UPDATE meta SET value=25 WHERE key='version'").run()
        } finally {
          database.close()
        }
      },
      expected: 'source-unsupported',
    },
    {
      label: 'missing last compatible version',
      setup: (db) => {
        const database = new DatabaseSync(db)

        try {
          database.prepare("DELETE FROM meta WHERE key='last_compatible_version'").run()
        } finally {
          database.close()
        }
      },
      expected: 'source-unsupported',
    },
    {
      label: 'mismatched last compatible version',
      setup: (db) => {
        const database = new DatabaseSync(db)

        try {
          database.prepare("UPDATE meta SET value=25 WHERE key='last_compatible_version'").run()
        } finally {
          database.close()
        }
      },
      expected: 'source-unsupported',
    },
    {
      label: 'legacy wrong metadata key',
      setup: (db) => {
        const database = new DatabaseSync(db)

        try {
          database.exec(
            "DELETE FROM meta WHERE key='last_compatible_version';" +
              "INSERT INTO meta(key, value) VALUES('compatible_version', 24);",
          )
        } finally {
          database.close()
        }
      },
      expected: 'source-unsupported',
    },
    {
      label: 'partitioned row with same-site serialized ancestor',
      setup: (db) => {
        const database = new DatabaseSync(db)

        try {
          database
            .prepare('UPDATE cookies SET top_frame_site_key=?, has_cross_site_ancestor=0')
            .run('https://top.test')
        } finally {
          database.close()
        }
      },
      expected: 'source-unsupported',
    },
    {
      label: 'invalid ancestor-chain bit',
      setup: (db) => {
        const database = new DatabaseSync(db)

        try {
          database.prepare('UPDATE cookies SET has_cross_site_ancestor=2').run()
        } finally {
          database.close()
        }
      },
      expected: 'source-unsupported',
    },
    {
      label: 'v20 row',
      setup: (db) => {
        const database = new DatabaseSync(db)
        const v20 = Buffer.concat([Buffer.from('v20'), Buffer.alloc(16, 1)])

        try {
          database.prepare('UPDATE cookies SET encrypted_value=?').run(v20)
        } finally {
          database.close()
        }
      },
      expected: 'source-unsupported',
    },
  ]

  for (const item of cases) {
    const testHome = path.join(root, randomUUID())
    const testChrome = path.join(testHome, 'Library', 'Application Support', 'Google', 'Chrome')

    makeChrome(testHome)
    const db = path.join(testChrome, profileDir, 'Cookies')

    mkdirSync(path.dirname(db), { recursive: true })
    database(db, { host: 'auth.example.com', value: 'secret' })
    item.setup(db)
    const [candidate] = await discoverChromeProfiles(testHome)
    let keyCalls = 0

    await assert.rejects(
      readChromeCookies(
        candidate,
        path.join(testHome, 'imports'),
        async () => {
          keyCalls += 1

          return password
        },
        testHome,
      ),
      (error: unknown) => error instanceof CookieImportError && error.code === item.expected,
      item.label,
    )
    if (item.label !== 'wrong host hash') assert.equal(keyCalls, 0, item.label)
  }
})
