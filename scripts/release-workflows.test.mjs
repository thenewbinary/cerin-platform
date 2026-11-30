import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { composeReleaseMetadata, validateManifest } from '../apps/desktop/scripts/release-macos.mjs'

const read = (name) =>
  readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8')

const releases = {
  'release-backend.yml': 'backend-v',
  'release-desktop.yml': 'v',
  'release-cli.yml': 'cli-v',
  'release-ios.yml': 'ios-v',
}

function jobs(workflow) {
  const body = workflow.slice(workflow.indexOf('\njobs:\n'))
  const parts = body.split(/^ {2}([a-z0-9_-]+):\n/mu).slice(1)
  const result = {}

  for (let i = 0; i < parts.length; i += 2) result[parts[i]] = parts[i + 1]

  return result
}

function needs(job) {
  const match = job.match(/^ {4}needs: (.+)$/mu)

  if (!match) return []

  return match[1]
    .replace(/[[\]]/gu, '')
    .split(',')
    .map((name) => name.trim())
}

for (const [name, prefix] of Object.entries(releases)) {
  test(`${name} cannot publish without the provenance gate`, () => {
    const workflow = read(name)
    const on = workflow.slice(workflow.indexOf('\non:\n'), workflow.indexOf('\nconcurrency:'))

    // Only a dispatch, so main's reviewed copy of this file is what runs. A
    // tag push would load the file from the tagged commit, which can drop the gate.
    assert.deepEqual(on.match(/^ {2}[a-z_]+:/gmu), ['  workflow_dispatch:'])
    assert.doesNotMatch(workflow, /github\.ref_name|github\.sha/u)

    const all = jobs(workflow)

    assert.match(all.provenance, /^ {4}uses: \.\/\.github\/workflows\/release-provenance\.yml$/mu)
    assert.match(all.provenance, /^ {6}tag: \$\{\{ inputs\.tag \}\}$/mu)
    assert.match(all.provenance, new RegExp(`^ {6}prefix: ${prefix}$`, 'mu'))

    const gated = new Set(['provenance'])

    for (const [job, text] of Object.entries(all)) {
      if (job === 'provenance') continue
      const deps = needs(text)

      assert.ok(
        deps.some((dep) => gated.has(dep)),
        `${job} must need provenance or a job that does`,
      )
      gated.add(job)
      const checkouts = text.match(/uses: actions\/checkout@/gu) ?? []
      const pinned = text.match(/^ {10}ref: \$\{\{ needs\.provenance\.outputs\.sha \}\}$/gmu) ?? []

      assert.equal(pinned.length, checkouts.length, `${job} must check out the verified commit`)
      if (checkouts.length > 0)
        assert.ok(deps.includes('provenance'), `${job} reads the verified commit`)
    }
  })
}

test('the gate runs only from main and returns the commit it verified', () => {
  const gate = read('release-provenance.yml')

  assert.match(
    gate,
    /^ {4}if: github\.repository == 'thenewbinary\/cerin-platform' && github\.ref == 'refs\/heads\/main'$/mu,
  )
  assert.match(gate, /^ {10}ref: main$/mu)
  assert.match(gate, /bash scripts\/verify-release-provenance\.sh "\$SHA"\n {10}echo "sha=\$SHA"/u)
  assert.match(gate, /value: \$\{\{ jobs\.verify\.outputs\.sha \}\}/u)
})

test('Desktop keeps its macOS feed isolated from the other-platform workflow', () => {
  const pkg = JSON.parse(
    readFileSync(new URL('../apps/desktop/package.json', import.meta.url), 'utf8'),
  )
  const workflow = read('release-desktop.yml')
  const macTargets = pkg.build.mac.target.map((target) => target.arch)

  assert.equal(pkg.build.publish, null)
  assert.equal(pkg.build.mac.identity, 'Cerin Labs, LLC (MT4V6HEGSU)')
  assert.deepEqual(macTargets, [['arm64'], ['arm64']])
  assert.deepEqual(pkg.build.mac.publish, [
    {
      provider: 'github',
      owner: 'thenewbinary',
      repo: 'cerin-desktop-releases',
      channel: 'latest',
      tagNamePrefix: 'v',
      private: false,
    },
  ])
  assert.equal(pkg.build.dmg.sign, true)
  assert.equal(pkg.build.dmg.writeUpdateInfo, false)
  assert.equal(pkg.scripts.release, 'node scripts/release-macos.mjs prepare')
  assert.doesNotMatch(
    workflow,
    /matrix\.platform == 'mac'|mac-update-manifest|MAC_CERTS|APPLE_API_KEY|macOS/u,
  )
  assert.match(workflow, /windows-2025/u)
  assert.match(workflow, /ubuntu-24\.04-arm/u)
  assert.match(workflow, /Windows builds are signed\. Linux builds are unsigned\./u)
  assert.match(workflow, /BASE='https:\/\/cerin-releases\.s3\.amazonaws\.com\/desktop'/u)
  for (const asset of ['x64.exe', 'arm64.exe', 'x86_64.AppImage', 'arm64.AppImage'])
    assert.match(workflow, new RegExp(`Cerin-\\$VERSION-${asset.replace('.', '\\.')}`, 'u'))
})

test('release metadata uses manifest paths and exact checksum/provenance contents', () => {
  const version = '0.137.4'
  const sourceCommit = 'a'.repeat(40)
  const zipName = `Cerin-${version}-arm64.zip`
  const zipSha512 = 'zip-sha512'
  const normalized = validateManifest({
    manifest: {
      version,
      files: [{ url: zipName, sha512: zipSha512, size: 123 }],
      path: zipName,
      sha512: zipSha512,
      minimumSystemVersion: '21.0.0',
    },
    manifestPath: '/release/latest-mac.yml',
    version,
    zipName,
    sha512: zipSha512,
    size: 123,
  })

  assert.deepEqual(normalized, { sha512: zipSha512, size: 123, zipName })

  const paths = {
    zip: `/release/${zipName}`,
    blockmap: `/release/${zipName}.blockmap`,
    dmg: `/release/Cerin-${version}-arm64.dmg`,
    manifest: '/release/latest-mac.yml',
    checksums: '/release/SHA256SUMS.txt',
    provenance: '/release/provenance.json',
  }
  const validated = { ...paths, ...normalized }
  const hashes = new Map([
    [paths.zip, '1'.repeat(64)],
    [paths.blockmap, '2'.repeat(64)],
    [paths.dmg, '3'.repeat(64)],
    [paths.manifest, '4'.repeat(64)],
  ])
  const metadata = composeReleaseMetadata({
    files: [validated.zip, validated.blockmap, validated.dmg, validated.manifest],
    hashes,
    checksumsPath: paths.checksums,
    version,
    sourceCommit,
    updaterSha512: normalized.sha512,
    updaterSize: normalized.size,
  })

  assert.equal(validated.manifest, paths.manifest, 'manifest validation keeps the path')
  assert.equal(
    metadata.checksums,
    [
      `${'1'.repeat(64)}  ${zipName}`,
      `${'2'.repeat(64)}  ${zipName}.blockmap`,
      `${'3'.repeat(64)}  Cerin-${version}-arm64.dmg`,
      `${'4'.repeat(64)}  latest-mac.yml`,
      '',
    ].join('\n'),
  )
  assert.deepEqual(JSON.parse(metadata.provenance), {
    sourceRepository: 'thenewbinary/cerin-platform',
    sourceCommit,
    sourceTag: 'v0.137.4',
    version,
    architecture: 'arm64',
    minimumSystemVersion: '21.0.0',
    updaterManifest: 'latest-mac.yml',
    updaterFile: zipName,
    updaterSha512: zipSha512,
    updaterSize: 123,
    checksums: 'SHA256SUMS.txt',
  })
})
