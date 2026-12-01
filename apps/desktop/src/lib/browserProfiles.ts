import { t } from '../i18n/index.ts'

import type { BrowserErrorCode, BrowserProfile } from '../api/browser-profiles'

/** Main's ID for the profile that keeps the browser data from before profiles. */
export const DEFAULT_BROWSER_PROFILE_ID = 'default'
export const PROFILE_NAME_LIMIT = 80
export const PROFILE_LIMIT = 50

/** The profile catalog as the renderer last read it from main. */
export type BrowserProfilesState =
  | { status: 'loading' }
  | { status: 'ready'; profiles: BrowserProfile[] }
  | { status: 'error'; code: BrowserErrorCode }

/** What a tab may mount: only an active profile main listed, never a stand-in. */
export type ProfileBinding =
  | { status: 'loading' }
  | { status: 'ready'; profile: BrowserProfile }
  | { status: 'blocked'; reason: 'catalog' | 'profile' }

export function bindProfile(state: BrowserProfilesState, profileId?: string): ProfileBinding {
  if (state.status === 'loading') return state
  if (state.status === 'error') return { status: 'blocked', reason: 'catalog' }
  const id = profileId ?? DEFAULT_BROWSER_PROFILE_ID
  const profile = state.profiles.find((candidate) => candidate.id === id)

  return profile?.state === 'active'
    ? { status: 'ready', profile }
    : { status: 'blocked', reason: 'profile' }
}

export function profileName(profile: Pick<BrowserProfile, 'isDefault' | 'name'>): string {
  return profile.isDefault ? t('Default') : profile.name
}

/** The hand-checked problem with a new name, or null when main may have it. */
export function profileNameProblem(
  name: string,
  profiles: BrowserProfile[],
  renaming?: BrowserProfile,
): string | null {
  const trimmed = name.trim()

  if (!trimmed) return t('Enter a profile name.')
  if (trimmed.length > PROFILE_NAME_LIMIT) {
    return t('Profile names can be up to {max} characters.', { max: PROFILE_NAME_LIMIT })
  }
  const taken = profiles.some(
    (profile) =>
      profile.id !== renaming?.id &&
      profileName(profile).toLocaleLowerCase() === trimmed.toLocaleLowerCase(),
  )

  return taken
    ? t('A profile named {name} already exists. Choose a different name.', { name: trimmed })
    : null
}

export function tooManyProfiles(profiles: BrowserProfile[]): boolean {
  return profiles.filter((profile) => profile.state === 'active').length >= PROFILE_LIMIT
}

export const TOO_MANY_PROFILES = () =>
  t('You can have up to {max} profiles. Delete one to create another.', { max: PROFILE_LIMIT })

export const CATALOG_CORRUPT = () =>
  t(
    'Cerin could not load your browser profiles, so browser tabs are paused. Nothing was changed. Restart Cerin and try again.',
  )

export function createProblem(code: BrowserErrorCode): string {
  if (code === 'catalog-corrupt') return CATALOG_CORRUPT()
  if (code === 'invalid-input') return t('That name cannot be used. Change it and try again.')

  return t('Could not create the profile. Try again.')
}

export function renameProblem(code: BrowserErrorCode): string {
  if (code === 'catalog-corrupt') return CATALOG_CORRUPT()
  if (code === 'invalid-input') return t('That name cannot be used. Change it and try again.')
  if (code === 'profile-not-found') {
    return t('That profile no longer exists. Refresh the list and try again.')
  }

  return t('Could not rename the profile. Try again.')
}

export function deleteProblem(code: BrowserErrorCode, name: string): string {
  if (code === 'catalog-corrupt') return CATALOG_CORRUPT()
  if (code === 'profile-in-use') {
    return t(
      '{name} is still in use by a tab, download or import, so it was not deleted. Close it, then try again.',
      { name },
    )
  }
  if (code === 'cleanup-failed') {
    return t('Could not finish deleting {name}. It stays unavailable until you delete it again.', {
      name,
    })
  }
  if (code === 'profile-not-found') {
    return t('That profile no longer exists. Refresh the list and try again.')
  }
  if (code === 'default-profile-immutable') return t('The Default profile cannot be deleted.')

  return t('Could not delete {name}. Try again.', { name })
}

export function deleteBody(tabs: number): string {
  if (tabs === 0) {
    return t(
      'This deletes the profile’s sign-ins, site data, cache and extensions. Your other profiles and downloaded files stay as they are. This cannot be undone.',
    )
  }
  if (tabs === 1) {
    return t(
      'This closes 1 open tab in this profile. It then deletes the profile’s sign-ins, site data, cache and extensions. Your other profiles and downloaded files stay as they are. This cannot be undone.',
    )
  }

  return t(
    'This closes {count} open tabs in this profile. It then deletes the profile’s sign-ins, site data, cache and extensions. Your other profiles and downloaded files stay as they are. This cannot be undone.',
    { count: tabs },
  )
}
