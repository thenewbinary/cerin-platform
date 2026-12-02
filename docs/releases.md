# Releases

Desktop, Backend and iOS have independent versions in their `apps/*/package.json`
files. Release workflows publish software for download, self-hosting or
TestFlight; they do not deploy the hosted service.

## Release a component

1. Merge a version-only PR after the required CI checks pass. Use a Patch for
   fixes and other changes, or a Minor when adding features. Major versions need
   an explicit maintainer decision and an `X.0.0` baseline.
2. Tag that reviewed commit on `main`: `vX.Y.Z` for Desktop, `backend-vX.Y.Z`
   for Backend, `cli-vX.Y.Z` for the CLI or `ios-vX.Y.Z` for iOS. The version
   must exactly match the component's package version. Pushing the tag does not
   start anything.
3. Dispatch the release from `main` with the tag as input, for example
   `gh workflow run release-backend.yml --ref main -f tag=backend-vX.Y.Z`. Its
   first job checks that the tagged commit is one the merge queue put on `main`
   (reachable from `main`, signed by GitHub, and the head of a successful
   `merge_group` run); every later job builds that commit. A tag on any other
   commit fails before anything builds.

Releases are dispatched from `main` rather than triggered by tag pushes because
a tag push runs the workflow file of the tagged commit, which could leave out the
check. A dispatch from any other branch runs that branch's file, so each release
Environment must allow deployments from the `main` branch only. To retry,
re-run the failed jobs of the run (`gh run rerun <run-id> --failed`) or dispatch
again with the same tag. Forks skip publication. Do not move an existing release
tag; publish a new version when the source changes. Maintainers must restrict creation and deletion of
`v*`, `cli-v*`, `backend-v*` and `ios-v*` tags with repository rulesets.

## Desktop

`release-desktop.yml` retains the existing Windows and Linux release path. It no
longer builds, announces, or publishes macOS artifacts.

macOS arm64 releases use the native
`apps/desktop/scripts/release-macos.mjs` operator and the public
`thenewbinary/cerin-desktop-releases` repository. The app has no GitHub token:
`electron-updater` reads the public release and its `latest-mac.yml` asset. The
separate distribution repository keeps this channel independent of CLI, backend,
iOS, and other releases in the source repository.

The operator requires:

- A clean source checkout at `origin/main`, with the review tag `vX.Y.Z` at that
  exact commit and the package version set to `X.Y.Z`.
- The existing Developer ID Application identity in the login keychain and the
  `cerin-platform-notary` `notarytool` profile. Private keys are not exported and
  the app receives no token.
- A current `build/local-runtime/darwin-arm64` bundle for the release commit.
- A public dedicated release repository and authenticated `gh` CLI.
- `CERIN_RELEASE_WORK_ROOT` under `/Volumes/Lexar`; build caches live under its
  `cache` directory.
- A separately mounted `/Volumes/Lexar` volume and at least 20 GiB free on `/`.

For a branch-local, provider-free smoke check, run
`node apps/desktop/scripts/release-macos.mjs verify <artifact-directory> --local`
against a signed, un-notarized payload.

From `apps/desktop`, prepare and verify a complete draft:

```bash
pnpm release
```

This builds the signed arm64 ZIP and DMG, notarizes and staples the app, notarizes
and staples the final DMG separately, creates a draft release, uploads all assets,
and downloads them again for validation. It does not publish the draft or replace
the public latest release. The DMG is excluded from `latest-mac.yml`;
`electron-updater` installs from the ZIP. This keeps the manifest SHA-512 tied to
the final ZIP when DMG stapling changes the DMG bytes.

After the targeted review of the complete draft:

```bash
pnpm release:macos:publish
```

Only this publish command makes the release public: it downloads and revalidates
every draft asset, then marks the release stable, non-prerelease, and latest.
Existing 0.137.2 installations have no embedded feed and cannot update themselves;
the first corrected build must be installed once. `0.137.3` is that bootstrap and
`0.137.4` is the first automatic update acceptance pair.

## Self-hosted Backend image

`release-backend.yml` publishes the existing `apps/backend/Dockerfile` for
`linux/amd64` and `linux/arm64` as:

```text
ghcr.io/thenewbinary/cerin-backend:vX.Y.Z
```

The workflow uses the repository's built-in `GITHUB_TOKEN` with `packages: write`;
no cloud credentials are needed. After the image is published successfully, a
GitHub Release records the image reference and digest with automatically generated
release notes. Backend releases do not replace the Desktop latest release. The Dockerfile copies only application source,
locked production dependencies and scripts, not deployment configuration.

Configure the `backend-release` Environment with maintainer approval, no
self-review or administrator bypass, and deployments from the `main` branch only.
The image signature names `release-backend.yml@refs/heads/main` and carries the
release commit as its `commit` annotation; verify both before deploying.
GitHub packages are private by default on first publication: an administrator
must set this package's visibility to **public** and verify an anonymous pull
before advertising it for self-hosting. There is no floating `latest` tag; pin a
version (or the published digest) in your deployment.

Building this image does not modify the Compose development stack or any hosted
production deployment. Production deployment configuration and credentials are
managed independently.

## iOS

`release-ios.yml` archives the app with the version in `apps/ios/package.json`,
uploads it to TestFlight, and adds it to the **External Beta** group, which
submits it for Beta App Review. The build number is the run's UTC minute
(`YYYYMMDDHHMM`), so it keeps increasing past builds uploaded before this
workflow existed. A build that is still processing after 30 minutes is left for
a maintainer to attach by hand.

To see where the newest builds stand, run `ios-testflight-status.yml` from
`main`. It is read-only and lists each build's processing and Beta App Review
state in the run summary.

Once the build is processed, the workflow also submits the version for App
Store review, released automatically after approval, and publishes an
`iOS vX.Y.Z` GitHub Release. Both use `apps/ios/whats-new.txt` as the release
notes, so update it in the version-only PR. The new App Store version copies the
remaining metadata from the live version.

Configure the `ios-release` Environment with maintainer approval, no self-review
or administrator bypass, and deployments from the `main` branch only. Store these as
Environment secrets:

- `APPLE_API_KEY_BASE64` (base64 App Store Connect `.p8` key), `APPLE_API_KEY_ID`
  and `APPLE_API_ISSUER`.
- `APPLE_DIST_CERT_P12_BASE64` and `APPLE_DIST_CERT_PASSWORD`, the Apple
  Distribution identity, created once and reused so builds never request new
  certificates.
- `APPLE_APPSTORE_PROFILE_BASE64`, the App Store provisioning profile for
  `ai.cerin.ios`. Its name must match `PROVISIONING_PROFILE_SPECIFIER` in the
  project and `ExportOptions.plist`. If it lacks Push Notifications, the build ships without push
  and the run warns.
- `APPLE_WIDGETS_APPSTORE_PROFILE_BASE64`, the App Store provisioning profile
  for the Live Activity extension, `ai.cerin.ios.widgets`, named the same way.
