import { useState } from 'react'

import { api } from '../../api'
import { profileTabIds } from '../../app/workspace/store/dockBrowserTabs'
import { Modal } from '../../components/Modal'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { refreshBrowserProfiles, useBrowserProfiles } from '../../hooks/useBrowserProfiles'
import { t } from '../../i18n'
import {
  createProblem,
  deleteBody,
  profileName,
  profileNameProblem,
  renameProblem,
  TOO_MANY_PROFILES,
  tooManyProfiles,
} from '../../lib/browserProfiles'

import { deleteProfile } from './deleteProfile'

import type { BrowserProfile } from '../../api/browser-profiles'

/** Names a new profile, or renames one. Mount it to open it. */
export function ProfileNameDialog({
  renaming,
  onClose,
  onCreated,
}: {
  renaming?: BrowserProfile
  onClose: () => void
  onCreated?: (profile: BrowserProfile) => void
}) {
  const catalog = useBrowserProfiles()
  const profiles = catalog.status === 'ready' ? catalog.profiles : []
  const [draft, setDraft] = useState(renaming ? profileName(renaming) : '')
  const [busy, setBusy] = useState(false)
  const failedTitle = renaming
    ? t('Could not rename the profile. Try again.')
    : t('Could not create the profile. Try again.')

  const save = async () => {
    const problem = profileNameProblem(draft, profiles, renaming)

    if (problem) {
      toast.error(problem)

      return
    }
    if (!renaming && tooManyProfiles(profiles)) {
      toast.error(TOO_MANY_PROFILES())

      return
    }
    setBusy(true)
    try {
      const name = draft.trim()
      const answer = renaming
        ? await api.browserProfileRename(renaming.id, name)
        : await api.browserProfileCreate(name)

      void refreshBrowserProfiles()
      if (!answer.ok) {
        toast.error(renaming ? renameProblem(answer.error.code) : createProblem(answer.error.code))

        return
      }
      onCreated?.(answer.value)
      onClose()
    } catch (error) {
      toast.apiError(failedTitle, error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={renaming ? t('Rename profile') : t('New profile')}
      appearance="prompt"
      width={420}
      description={
        renaming
          ? t('Renaming changes only the name. Tabs and sign-ins stay as they are.')
          : t(
              'Each profile keeps its own sign-ins, site data and extensions. A new profile starts with none.',
            )
      }
      footer={
        <div className="flex justify-end gap-2 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void save()}>
            {renaming ? t('Save name') : t('Create profile')}
          </Button>
        </div>
      }
    >
      <label className="flex flex-col gap-1.5 px-5 pb-4 text-[12px] text-secondary">
        {t('Profile name')}
        <input
          autoFocus
          value={draft}
          maxLength={200}
          placeholder={t('Work')}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !busy) void save()
          }}
          className={`${fieldClass} h-9`}
        />
      </label>
    </Modal>
  )
}

/** Lists every profile with Rename and Delete; Default can only be renamed. Mount it to open it. */
export function ManageProfilesDialog({ onClose }: { onClose: () => void }) {
  const catalog = useBrowserProfiles()
  const profiles = catalog.status === 'ready' ? catalog.profiles : []
  const [renaming, setRenaming] = useState<BrowserProfile | null>(null)
  const [deleting, setDeleting] = useState<BrowserProfile | null>(null)
  const [creating, setCreating] = useState(false)

  return (
    <>
      <Modal
        open={!renaming && !deleting && !creating}
        onClose={onClose}
        title={t('Manage profiles')}
        width={480}
        footer={
          <div className="flex justify-between gap-2 px-5 py-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (tooManyProfiles(profiles)) toast.error(TOO_MANY_PROFILES())
                else setCreating(true)
              }}
            >
              {t('New profile')}
            </Button>
            <Button size="sm" onClick={onClose}>
              {t('Done')}
            </Button>
          </div>
        }
      >
        <ul className="flex flex-col divide-y divide-line-control px-5 py-4">
          {profiles.map((profile) => (
            <li key={profile.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] text-main">{profileName(profile)}</div>
                {profile.isDefault && (
                  <div className="text-[12px] text-tertiary">
                    {t('Default holds the browser data you already had.')}
                  </div>
                )}
                {profile.state === 'quarantined' && (
                  <div className="text-[12px] text-tertiary">
                    {t('Deletion did not finish. This profile is unavailable until it is deleted.')}
                  </div>
                )}
              </div>
              {profile.state === 'active' && (
                <Button variant="ghost" size="sm" onClick={() => setRenaming(profile)}>
                  {t('Rename')}
                </Button>
              )}
              {!profile.isDefault && (
                <Button variant="ghost" size="sm" onClick={() => setDeleting(profile)}>
                  {profile.state === 'quarantined' ? t('Finish deleting') : t('Delete')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Modal>
      {renaming && <ProfileNameDialog renaming={renaming} onClose={() => setRenaming(null)} />}
      {creating && <ProfileNameDialog onClose={() => setCreating(false)} />}
      {deleting && (
        <AppAlertDialog
          open
          title={t('Delete {name}?', { name: profileName(deleting) })}
          description={deleteBody(profileTabIds(deleting.id).length)}
          confirmLabel={t('Delete profile')}
          cancelLabel={t('Keep profile')}
          destructive
          onConfirm={() => deleteProfile(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  )
}
