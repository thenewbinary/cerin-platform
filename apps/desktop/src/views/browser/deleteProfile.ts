import { api } from '../../api'
import { closeWorkspaceTab, profileTabIds } from '../../app/workspace/store/dockBrowserTabs'
import { toast, toastManager } from '../../components/ui/toast'
import { refreshBrowserProfiles } from '../../hooks/useBrowserProfiles'
import { t } from '../../i18n'
import { deleteProblem, profileName } from '../../lib/browserProfiles'

import type { BrowserProfile } from '../../api/browser-profiles'

/** How long a delete waits for the closed tabs' pages to let go of the profile. */
const RELEASE_TRIES = 6
const RELEASE_STEP_MS = 300

/** The refusal toast still open for each profile, closed once a later delete goes through. */
const refusals = new Map<string, string>()

/**
 * Closes this window's tabs in the profile, then asks main to delete it. Main
 * refuses while a page still holds the profile, so a refusal right after the
 * tabs closed is retried briefly before it is reported. Error toasts stay until
 * dismissed, so a delete that goes through closes the profile's last refusal.
 */
export async function deleteProfile(profile: BrowserProfile) {
  const name = profileName(profile)
  const closed = profileTabIds(profile.id)

  for (const tabId of closed) closeWorkspaceTab(tabId)
  try {
    let answer = await api.browserProfileDelete(profile.id)

    for (let tries = 1; closed.length > 0 && tries < RELEASE_TRIES; tries += 1) {
      if (answer.ok || answer.error.code !== 'profile-in-use') break
      await new Promise((resolve) => setTimeout(resolve, RELEASE_STEP_MS))
      answer = await api.browserProfileDelete(profile.id)
    }
    if (answer.ok) {
      const refusal = refusals.get(profile.id)

      if (refusal !== undefined) toastManager.close(refusal)
      refusals.delete(profile.id)
      toast.success(t('Deleted {name}.', { name }))
    } else refusals.set(profile.id, toast.error(deleteProblem(answer.error.code, name)))
  } catch (error) {
    toast.apiError(t('Could not delete {name}. Try again.', { name }), error)
  } finally {
    void refreshBrowserProfiles()
  }
}
