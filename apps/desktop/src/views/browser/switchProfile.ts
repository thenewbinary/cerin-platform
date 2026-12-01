import { toast } from '../../components/ui/toast'
import { refreshBrowserProfiles } from '../../hooks/useBrowserProfiles'
import { t } from '../../i18n'
import { profileName } from '../../lib/browserProfiles'

import type { BrowserProfile } from '../../api/browser-profiles'
import type { ProfileBinding } from '../../lib/browserProfiles'

/**
 * Moves the tab to `target` once main still lists it as active; otherwise the
 * tab stays where it is and says so.
 */
export async function switchProfile(
  binding: ProfileBinding,
  target: BrowserProfile,
  onProfileChange: (profileId: string) => void,
) {
  if (binding.status !== 'ready' || target.id === binding.profile.id) return
  const name = profileName(target)
  const next = await refreshBrowserProfiles()
  const fresh =
    next.status === 'ready'
      ? next.profiles.find((profile) => profile.id === target.id && profile.state === 'active')
      : undefined

  if (!fresh) {
    toast.error(
      t('Could not switch to {profile}. This tab stays in its current profile.', {
        profile: name,
      }),
    )

    return
  }
  onProfileChange(fresh.id)
  toast.success(t('Switched to {profile}.', { profile: profileName(fresh) }))
}
