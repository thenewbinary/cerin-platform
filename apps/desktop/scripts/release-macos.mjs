#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { bundleState, stagedStamp } from '../local-runtime/bundle-stamp.mjs'

const SOURCE_REPOSITORY = 'thenewbinary/cerin-platform'
const RELEASE_REPOSITORY = 'thenewbinary/cerin-desktop-releases'
const NOTARY_PROFILE = 'cerin-platform-notary'
const MINIMUM_SYSTEM_VERSION = '21.0.0'
const EXPECTED_BUNDLE_ID = 'ai.cerin.desktop'
const EXPECTED_TEAM_ID = 'MT4V6HEGSU'
const EXPECTED_AUTHORITY = 'Developer ID Application: Cerin Labs, LLC (MT4V6HEGSU)'
const LEXAR_ROOT = '/Volumes/Lexar'
const MINIMUM_FREE_BYTES = 20 * 1024 ** 3
const ARCH = 'arm64'
const scriptFile = fileURLToPath(import.meta.url)
const desktopDir = dirname(dirname(scriptFile))
const repoRoot = resolve(desktopDir, '../..')
const loadModule = createRequire(import.meta.url)

function fail(message) {
  throw new Error(message)
}

function load(source) {
  return loadModule('js-yaml').load(source)
}

function dump(value, options) {
  return loadModule('js-yaml').dump(value, options)
}

function commandText(command, args) {
  return [command, ...args].join(' ')
}

function run(command, args, cwd, env) {
  process.stderr.write(`\n$ ${commandText(command, args)}\n`)
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' })

  if (result.error) throw new Error(`${commandText(command, args)} failed: ${result.error.message}`)
  if (result.status !== 0)
    throw new Error(`${commandText(command, args)} exited ${String(result.status)}`)
}

function capture(command, args, cwd, env, stderrOutput) {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8' })

  if (result.error) throw new Error(`${commandText(command, args)} failed: ${result.error.message}`)
  if (result.status !== 0) {
    const detail = `${result.stdout}${result.stderr}`.trim() || 'no diagnostic output'

    throw new Error(`${commandText(command, args)} exited ${String(result.status)}: ${detail}`)
  }

  return stderrOutput === 'include'
    ? `${result.stdout}${result.stderr}`.trim()
    : result.stdout.trim()
}

function workRoot() {
  const value = process.env.CERIN_RELEASE_WORK_ROOT
  const root = resolve(value ?? '')

  if (!value || (root !== LEXAR_ROOT && !root.startsWith(`${LEXAR_ROOT}/`)))
    fail('Set CERIN_RELEASE_WORK_ROOT to an absolute path under /Volumes/Lexar')

  return root
}

function assertReleaseDiskPolicy() {
  const lexar = resolve(LEXAR_ROOT)
  const root = statfsSync('/')
  const rootFree = Number(root.bavail) * Number(root.bsize)

  if (!existsSync(lexar) || !statSync(lexar).isDirectory())
    fail(`Required release disk is not mounted: ${lexar}`)
  if (statSync(lexar).dev === statSync('/Volumes').dev)
    fail(`${lexar} is not a separately mounted volume`)
  if (rootFree < MINIMUM_FREE_BYTES)
    fail(`At least 20 GiB free is required on /; found ${String(rootFree)} bytes`)
}

function releaseEnvironment(root) {
  const cacheRoot = join(root, 'cache')
  const tempDir = join(root, 'tmp')
  const env = { ...process.env }

  assertReleaseDiskPolicy()
  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'GITHUB_RELEASE_TOKEN']) delete env[name]
  if (env.CSC_LINK || env.CSC_KEY_PASSWORD)
    fail('Use the existing Developer ID identity in the login keychain; CSC_LINK is not supported')
  if (env.APPLE_API_KEY || env.APPLE_API_KEY_ID || env.APPLE_API_ISSUER)
    fail(`Use the existing ${NOTARY_PROFILE} notarytool profile instead of API-key variables`)

  mkdirSync(tempDir, { recursive: true })
  for (const directory of ['electron', 'electron-builder', 'npm', 'logs', 'node', 'xdg'])
    mkdirSync(join(cacheRoot, directory), { recursive: true })

  env.TMPDIR = tempDir
  env.ELECTRON_CACHE = join(cacheRoot, 'electron')
  env.ELECTRON_BUILDER_CACHE = join(cacheRoot, 'electron-builder')
  env.npm_config_cache = join(cacheRoot, 'npm')
  env.npm_config_logs_dir = join(cacheRoot, 'logs')
  env.NODE_COMPILE_CACHE = join(cacheRoot, 'node')
  env.XDG_CACHE_HOME = join(cacheRoot, 'xdg')
  env.APPLE_KEYCHAIN_PROFILE = NOTARY_PROFILE
  env.GITHUB_REPOSITORY = SOURCE_REPOSITORY

  return env
}

function readPackage() {
  return JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf8'))
}

function packageVersion() {
  return readPackage().version
}

function assertReleaseSource(version, env) {
  const tag = `v${version}`
  const branch = capture('git', ['rev-parse', '--abbrev-ref', 'HEAD'], repoRoot, env)
  const status = capture(
    'git',
    ['status', '--porcelain=v1', '--untracked-files=all'],
    repoRoot,
    env,
  )
  const head = capture('git', ['rev-parse', 'HEAD'], repoRoot, env)
  const originMain = capture('git', ['rev-parse', 'origin/main'], repoRoot, env)

  if (branch !== 'main') fail(`Release requires main, found ${branch}`)
  if (status) fail(`Release requires a clean checkout:\n${status}`)
  if (head !== originMain) fail(`HEAD ${head} is not origin/main ${originMain}`)
  const tagCommit = capture('git', ['rev-parse', `${tag}^{commit}`], repoRoot, env)
  if (tagCommit !== head) fail(`Tag ${tag} points to ${tagCommit}, not HEAD ${head}`)

  const remoteMain = JSON.parse(
    capture('gh', ['api', `repos/${SOURCE_REPOSITORY}/git/ref/heads/main`], repoRoot, env),
  ).object.sha

  if (head !== remoteMain) fail(`HEAD ${head} is not live origin/main ${remoteMain}`)

  run('bash', ['scripts/verify-release-provenance.sh', head], repoRoot, env)

  const sourceRef = JSON.parse(
    capture('gh', ['api', `repos/${SOURCE_REPOSITORY}/git/ref/tags/${tag}`], repoRoot, env),
  )
  const sourceTagCommit =
    sourceRef.object.type === 'tag'
      ? JSON.parse(
          capture(
            'gh',
            ['api', `repos/${SOURCE_REPOSITORY}/git/tags/${sourceRef.object.sha}`],
            repoRoot,
            env,
          ),
        ).object.sha
      : sourceRef.object.sha

  if (sourceTagCommit !== head) fail(`Remote tag ${tag} points to ${sourceTagCommit}, not ${head}`)

  return head
}

function assertReleaseRepository(env) {
  const repository = JSON.parse(
    capture(
      'gh',
      ['repo', 'view', RELEASE_REPOSITORY, '--json', 'isPrivate,visibility,defaultBranchRef'],
      repoRoot,
      env,
    ),
  )

  if (repository.isPrivate || repository.visibility !== 'PUBLIC')
    fail(`${RELEASE_REPOSITORY} must be public`)
  if (!repository.defaultBranchRef?.name) fail(`${RELEASE_REPOSITORY} has no default branch`)

  return repository.defaultBranchRef.name
}

function releaseSummary(tag, env) {
  const releases = JSON.parse(
    capture(
      'gh',
      [
        'release',
        'list',
        '-R',
        RELEASE_REPOSITORY,
        '--limit',
        '100',
        '--json',
        'tagName,isDraft,isPrerelease',
      ],
      repoRoot,
      env,
    ),
  )

  return releases.find((release) => release.tagName === tag) ?? null
}

function sha256Hex(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function sha512Base64(file) {
  return createHash('sha512').update(readFileSync(file)).digest('base64')
}

function artifactPaths(outputDir, version) {
  const zipName = `Cerin-${version}-${ARCH}.zip`
  const dmgName = `Cerin-${version}-${ARCH}.dmg`

  return {
    app: join(outputDir, `mac-${ARCH}`, 'Cerin.app'),
    zip: join(outputDir, zipName),
    blockmap: join(outputDir, `${zipName}.blockmap`),
    dmg: join(outputDir, dmgName),
    manifest: join(outputDir, 'latest-mac.yml'),
    checksums: join(outputDir, 'SHA256SUMS.txt'),
    provenance: join(outputDir, 'provenance.json'),
  }
}

function requireFile(file, description) {
  if (!existsSync(file)) fail(`${description} is missing: ${file}`)
}

export function validateManifest({ manifest, manifestPath, version, zipName, sha512, size }) {
  if (!manifest || typeof manifest !== 'object') fail(`Invalid update manifest: ${manifestPath}`)
  if (manifest.version !== version)
    fail(`Manifest version ${manifest.version} does not match ${version}`)
  if (!Array.isArray(manifest.files) || manifest.files.length !== 1)
    fail('Mac update manifest must contain exactly one file')

  const file = manifest.files[0]

  if (file.url !== zipName) fail(`Manifest file must be ${zipName}, found ${String(file.url)}`)
  if (file.sha512 !== sha512) fail('Manifest SHA-512 does not match the final ZIP')
  if (file.size !== size)
    fail(`Manifest size ${String(file.size)} does not match ZIP size ${String(size)}`)
  if (manifest.path !== zipName) fail(`Manifest path must be ${zipName}`)
  if (manifest.sha512 !== sha512) fail('Manifest top-level SHA-512 does not match the final ZIP')

  if (manifest.minimumSystemVersion !== MINIMUM_SYSTEM_VERSION)
    fail(`Manifest minimumSystemVersion must be ${MINIMUM_SYSTEM_VERSION}`)

  return { sha512, size, zipName }
}

function checkManifest(manifestPath, version, zip) {
  const manifest = load(readFileSync(manifestPath, 'utf8'))

  return validateManifest({
    manifest,
    manifestPath,
    version,
    zipName: basename(zip),
    sha512: sha512Base64(zip),
    size: statSync(zip).size,
  })
}

function setManifestMinimumSystemVersion(manifestPath) {
  const manifest = load(readFileSync(manifestPath, 'utf8'))

  if (!manifest || typeof manifest !== 'object') fail(`Invalid update manifest: ${manifestPath}`)
  manifest.minimumSystemVersion = MINIMUM_SYSTEM_VERSION
  writeFileSync(manifestPath, dump(manifest, { lineWidth: -1, noRefs: true }))
}

function validateAppUpdate(app) {
  const path = join(app, 'Contents', 'Resources', 'app-update.yml')

  requireFile(path, 'Packaged app-update.yml')
  const config = load(readFileSync(path, 'utf8'))

  if (config?.provider !== 'github') fail('Packaged updater provider must be github')
  if (config.owner !== 'thenewbinary' || config.repo !== 'cerin-desktop-releases')
    fail('Packaged updater must use the dedicated Cerin desktop release repository')
  if (config.channel !== 'latest') fail('Packaged updater channel must be latest')
  for (const key of ['token', 'privateToken'])
    if (config[key] != null) fail(`Packaged updater contains ${key}`)
}

function validateAppIdentity(app, version, env) {
  const info = join(app, 'Contents', 'Info.plist')
  const executable = join(app, 'Contents', 'MacOS', 'Cerin')
  const bundleId = capture(
    '/usr/libexec/PlistBuddy',
    ['-c', 'Print :CFBundleIdentifier', info],
    repoRoot,
    env,
  )
  const shortVersion = capture(
    '/usr/libexec/PlistBuddy',
    ['-c', 'Print :CFBundleShortVersionString', info],
    repoRoot,
    env,
  )
  const bundleVersion = capture(
    '/usr/libexec/PlistBuddy',
    ['-c', 'Print :CFBundleVersion', info],
    repoRoot,
    env,
  )
  const architectures = capture('lipo', ['-archs', executable], repoRoot, env).split(/\s+/u)

  if (bundleId !== EXPECTED_BUNDLE_ID)
    fail(`Bundle identifier is ${bundleId}, expected ${EXPECTED_BUNDLE_ID}`)
  if (shortVersion !== version) fail(`Bundle short version is ${shortVersion}, expected ${version}`)
  if (bundleVersion !== version) fail(`Bundle version is ${bundleVersion}, expected ${version}`)
  if (architectures.length !== 1 || architectures[0] !== ARCH)
    fail(`App architectures are ${architectures.join(', ')}, expected ${ARCH}`)

  run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app], repoRoot, env)
  const signature = capture('codesign', ['-dv', '--verbose=4', app], repoRoot, env, 'include')

  if (!signature.includes(`Identifier=${EXPECTED_BUNDLE_ID}`))
    fail('App signature has the wrong identifier')
  if (!signature.includes(`Authority=${EXPECTED_AUTHORITY}`))
    fail(`App signature is not from ${EXPECTED_AUTHORITY}`)
  if (!signature.includes(`TeamIdentifier=${EXPECTED_TEAM_ID}`))
    fail(`App signature has the wrong team; expected ${EXPECTED_TEAM_ID}`)
  if (!signature.includes('Runtime Version='))
    fail('App signature does not enable hardened runtime')
}

function validateDmgIdentity(dmg, env) {
  run('codesign', ['--verify', '--verbose=2', dmg], repoRoot, env)
  const signature = capture('codesign', ['-dv', '--verbose=4', dmg], repoRoot, env, 'include')

  if (!signature.includes(`Authority=${EXPECTED_AUTHORITY}`))
    fail(`DMG is not signed by ${EXPECTED_AUTHORITY}`)
  if (!signature.includes(`TeamIdentifier=${EXPECTED_TEAM_ID}`))
    fail(`DMG signature has the wrong team; expected ${EXPECTED_TEAM_ID}`)
}

function validateBuiltArtifacts(outputDir, version, requireNotarized, env, appPath) {
  const paths = { ...artifactPaths(outputDir, version), app: appPath }

  requireFile(paths.app, 'Packaged app')
  requireFile(paths.zip, 'Update ZIP')
  requireFile(paths.blockmap, 'Update ZIP blockmap')
  requireFile(paths.dmg, 'Installer DMG')
  requireFile(paths.manifest, 'Update manifest')

  validateAppUpdate(paths.app)
  validateAppIdentity(paths.app, version, env)
  validateDmgIdentity(paths.dmg, env)
  const normalized = checkManifest(paths.manifest, version, paths.zip)

  if (requireNotarized) {
    run('spctl', ['--assess', '--type', 'execute', '--verbose=4', paths.app], repoRoot, env)
    run('xcrun', ['stapler', 'validate', '-v', paths.app], repoRoot, env)
    run('xcrun', ['stapler', 'validate', '-v', paths.dmg], repoRoot, env)
    run(
      'spctl',
      [
        '--assess',
        '--type',
        'open',
        '--context',
        'context:primary-signature',
        '--verbose=4',
        paths.dmg,
      ],
      repoRoot,
      env,
    )
  }

  return { ...paths, ...normalized }
}

function notarizeDmg(dmg, env) {
  run(
    'xcrun',
    ['notarytool', 'submit', dmg, '--keychain-profile', NOTARY_PROFILE, '--wait'],
    repoRoot,
    env,
  )
  run('xcrun', ['stapler', 'staple', '-v', dmg], repoRoot, env)
}

export function composeReleaseMetadata({
  files,
  hashes,
  checksumsPath,
  version,
  sourceCommit,
  updaterSha512,
  updaterSize,
}) {
  const checksums = `${files
    .map((file) => `${hashes.get(file)}  ${basename(file)}`)
    .sort()
    .join('\n')}\n`
  const provenance = `${JSON.stringify(
    {
      sourceRepository: SOURCE_REPOSITORY,
      sourceCommit,
      sourceTag: `v${version}`,
      version,
      architecture: ARCH,
      minimumSystemVersion: MINIMUM_SYSTEM_VERSION,
      updaterManifest: 'latest-mac.yml',
      updaterFile: basename(files[0]),
      updaterSha512,
      updaterSize,
      checksums: basename(checksumsPath),
    },
    null,
    2,
  )}\n`

  return { checksums, provenance }
}

function writeReleaseMetadata(paths, version, sourceCommit) {
  const files = [paths.zip, paths.blockmap, paths.dmg, paths.manifest]
  const metadata = composeReleaseMetadata({
    files,
    hashes: new Map(files.map((file) => [file, sha256Hex(file)])),
    checksumsPath: paths.checksums,
    version,
    sourceCommit,
    updaterSha512: sha512Base64(paths.zip),
    updaterSize: statSync(paths.zip).size,
  })

  writeFileSync(paths.checksums, metadata.checksums)
  writeFileSync(paths.provenance, metadata.provenance)

  return [...files, paths.checksums, paths.provenance]
}

function downloadRelease(tag, directory, env) {
  rmSync(directory, { recursive: true, force: true })
  mkdirSync(directory, { recursive: true })
  run(
    'gh',
    ['release', 'download', tag, '-R', RELEASE_REPOSITORY, '--dir', directory, '--clobber'],
    repoRoot,
    env,
  )
}

function verifyRemoteDraft(tag, directory, version, sourceCommit, env) {
  const release = JSON.parse(
    capture(
      'gh',
      [
        'release',
        'view',
        tag,
        '-R',
        RELEASE_REPOSITORY,
        '--json',
        'assets,isDraft,isPrerelease,tagName,url',
      ],
      repoRoot,
      env,
    ),
  )
  const expected = [
    basename(artifactPaths(directory, version).zip),
    basename(artifactPaths(directory, version).blockmap),
    basename(artifactPaths(directory, version).dmg),
    'latest-mac.yml',
    'SHA256SUMS.txt',
    'provenance.json',
  ].sort()
  const actual = release.assets.map((asset) => asset.name).sort()

  if (!release.isDraft) fail(`${tag} is already public; refusing to replace it`)
  if (release.isPrerelease) fail(`${tag} is marked prerelease`)
  if (release.tagName !== tag) fail(`Draft tag is ${String(release.tagName)}, expected ${tag}`)
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    fail(`Draft assets differ. Expected ${expected.join(', ')}; found ${actual.join(', ')}`)

  downloadRelease(tag, directory, env)
  const paths = artifactPaths(directory, version)
  const provenance = JSON.parse(readFileSync(paths.provenance, 'utf8'))
  if (
    provenance.sourceRepository !== SOURCE_REPOSITORY ||
    provenance.sourceCommit !== sourceCommit ||
    provenance.sourceTag !== tag ||
    provenance.version !== version ||
    provenance.architecture !== ARCH ||
    provenance.minimumSystemVersion !== MINIMUM_SYSTEM_VERSION ||
    provenance.updaterManifest !== 'latest-mac.yml' ||
    provenance.updaterFile !== basename(paths.zip) ||
    provenance.updaterSha512 !== sha512Base64(paths.zip) ||
    provenance.updaterSize !== statSync(paths.zip).size
  )
    fail('Downloaded provenance does not match the source and ZIP')

  const checksums = new Map(
    readFileSync(paths.checksums, 'utf8')
      .trim()
      .split('\n')
      .map((line) => {
        const [digest, name] = line.split(/\s+/u)

        return [name, digest]
      }),
  )
  if (checksums.size !== 4) fail('Downloaded checksum file does not list exactly four artifacts')
  for (const file of [paths.zip, paths.blockmap, paths.dmg, paths.manifest]) {
    if (checksums.get(basename(file)) !== sha256Hex(file))
      fail(`Downloaded checksum does not match ${basename(file)}`)
  }

  const extracted = join(directory, 'extracted')
  rmSync(extracted, { recursive: true, force: true })
  mkdirSync(extracted, { recursive: true })
  run('ditto', ['-x', '-k', paths.zip, extracted], repoRoot, env)
  return validateBuiltArtifacts(directory, version, true, env, join(extracted, 'Cerin.app'))
}

async function verifyPublicRelease(tag, version) {
  const latestUrl = `https://github.com/${RELEASE_REPOSITORY}/releases/latest`
  const manifestUrl = `https://github.com/${RELEASE_REPOSITORY}/releases/download/${tag}/latest-mac.yml`
  const zipUrl = `https://github.com/${RELEASE_REPOSITORY}/releases/download/${tag}/Cerin-${version}-${ARCH}.zip`
  let lastError = 'not checked'

  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      const latest = await fetch(latestUrl)
      const manifestResponse = await fetch(manifestUrl, { cache: 'no-store' })
      const zipResponse = await fetch(zipUrl, { method: 'HEAD', redirect: 'follow' })

      if (!latest.ok || !manifestResponse.ok || !zipResponse.ok)
        throw new Error(
          `latest=${String(latest.status)} manifest=${String(manifestResponse.status)} zip=${String(zipResponse.status)}`,
        )
      if (!latest.url.endsWith(`/tag/${tag}`)) throw new Error(`Latest release is ${latest.url}`)

      const manifest = load(await manifestResponse.text())
      const size = Number(zipResponse.headers.get('content-length'))

      if (manifest.version !== version)
        throw new Error(`Public manifest is ${String(manifest.version)}`)
      if (manifest.minimumSystemVersion !== MINIMUM_SYSTEM_VERSION)
        throw new Error(
          `Public manifest minimumSystemVersion is ${String(manifest.minimumSystemVersion)}`,
        )
      if (manifest.files?.length !== 1 || manifest.files[0].url !== `Cerin-${version}-${ARCH}.zip`)
        throw new Error('Public manifest does not name the arm64 ZIP')
      if (size !== manifest.files[0].size)
        throw new Error('Public ZIP size does not match the manifest')

      return
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 5_000))
    }
  }

  fail(`Published ${tag} did not become the public latest release: ${lastError}`)
}

async function prepare() {
  const root = workRoot()
  const env = releaseEnvironment(root)
  const version = packageVersion()
  const tag = `v${version}`
  const sourceCommit = assertReleaseSource(version, env)
  const defaultBranch = assertReleaseRepository(env)
  const runtimePath = join(desktopDir, 'build', 'local-runtime', 'darwin-arm64')

  if (bundleState(runtimePath, stagedStamp()) !== 'ready')
    fail(
      'The darwin-arm64 local runtime is missing or stale; run local-runtime:prepare on the release commit',
    )

  const existing = releaseSummary(tag, env)
  if (existing && !existing.isDraft) fail(`${tag} already exists as a published release`)

  const outputDir = join(root, 'artifacts', version)
  rmSync(outputDir, { recursive: true, force: true })
  mkdirSync(outputDir, { recursive: true })

  run('pnpm', ['exec', 'vite', 'build'], desktopDir, env)
  run(
    'pnpm',
    [
      'exec',
      'electron-builder',
      '--mac',
      'zip',
      'dmg',
      `--${ARCH}`,
      '--publish',
      'never',
      '--config.forceCodeSigning=true',
      `--config.directories.output=${outputDir}`,
    ],
    desktopDir,
    env,
  )

  setManifestMinimumSystemVersion(artifactPaths(outputDir, version).manifest)
  const initial = validateBuiltArtifacts(
    outputDir,
    version,
    false,
    env,
    artifactPaths(outputDir, version).app,
  )
  notarizeDmg(initial.dmg, env)
  const paths = validateBuiltArtifacts(outputDir, version, true, env, initial.app)
  const assets = writeReleaseMetadata(paths, version, sourceCommit)

  if (!existing) {
    run(
      'gh',
      [
        'release',
        'create',
        tag,
        '-R',
        RELEASE_REPOSITORY,
        '--draft',
        '--target',
        defaultBranch,
        '--title',
        tag,
      ],
      repoRoot,
      env,
    )
  }

  run(
    'gh',
    ['release', 'upload', tag, '-R', RELEASE_REPOSITORY, '--clobber', ...assets],
    repoRoot,
    env,
  )
  verifyRemoteDraft(tag, join(root, 'remote', tag, 'draft'), version, sourceCommit, env)

  process.stdout.write(
    `Draft ${tag} is complete and verified. Public feed remains unchanged.\n` +
      `After the final targeted review: CERIN_RELEASE_WORK_ROOT=${root} pnpm --dir ${desktopDir} release:macos:publish\n`,
  )
}

async function publish() {
  const root = workRoot()
  const env = releaseEnvironment(root)
  const version = packageVersion()
  const tag = `v${version}`

  const sourceCommit = assertReleaseSource(version, env)
  assertReleaseRepository(env)
  const existing = releaseSummary(tag, env)

  if (!existing) fail(`${tag} has no draft release to publish`)
  if (!existing.isDraft) fail(`${tag} is already public`)

  verifyRemoteDraft(tag, join(root, 'remote', tag, 'publish-check'), version, sourceCommit, env)
  const published = capture(
    'gh',
    [
      'release',
      'edit',
      tag,
      '-R',
      RELEASE_REPOSITORY,
      '--draft=false',
      '--prerelease=false',
      '--latest',
    ],
    repoRoot,
    env,
  )

  await verifyPublicRelease(tag, version)
  process.stdout.write(`${published}\nPublished ${tag} as the public latest Cerin release.\n`)
}

function verifyLocal() {
  const root = workRoot()
  const env = releaseEnvironment(root)
  const outputDir = process.argv[3]

  if (!outputDir) fail('Usage: release-macos.mjs verify <artifact-directory> [--local]')
  const local = process.argv.includes('--local')
  const releaseDir = resolve(outputDir)
  if (local) setManifestMinimumSystemVersion(artifactPaths(releaseDir, packageVersion()).manifest)
  const paths = validateBuiltArtifacts(
    releaseDir,
    packageVersion(),
    !local,
    env,
    artifactPaths(releaseDir, packageVersion()).app,
  )

  process.stdout.write(
    `${local ? 'LOCAL UNRELEASED PAYLOAD' : 'RELEASE PAYLOAD'} verified: ${paths.zipName}\n` +
      `SHA-512 ${paths.sha512}\nSize ${String(paths.size)} bytes\n`,
  )
}

async function main() {
  const command = process.argv[2]

  if (command === 'prepare') await prepare()
  else if (command === 'publish') await publish()
  else if (command === 'verify') verifyLocal()
  else fail('Usage: release-macos.mjs prepare|publish|verify <artifact-directory> [--local]')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    process.stderr.write(
      `\nrelease-macos: ${error instanceof Error ? error.message : String(error)}\n`,
    )
    process.exitCode = 1
  })
}
