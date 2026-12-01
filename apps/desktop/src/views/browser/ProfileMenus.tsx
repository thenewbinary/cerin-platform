import {
  ChevronRight,
  Cookie,
  Ellipsis,
  PenLine,
  Plus,
  Scan,
  Settings2,
  UserRound,
} from 'lucide-react'
import { useState } from 'react'

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
  MenuTrigger,
} from '../../components/ui/menu'
import { toast } from '../../components/ui/toast'
import { refreshBrowserProfiles } from '../../hooks/useBrowserProfiles'
import { t } from '../../i18n'
import { profileName, TOO_MANY_PROFILES, tooManyProfiles } from '../../lib/browserProfiles'

import { ImportCookiesDialog } from './ImportCookiesDialog'
import { ManageProfilesDialog, ProfileNameDialog } from './ProfileDialogs'

import type { BrowserProfile } from '../../api/browser-profiles'

export type ProfileDialog = 'new' | 'manage' | 'import'

type ProfileMenuProps = {
  current: BrowserProfile
  profiles: BrowserProfile[]
  onSwitch: (profile: BrowserProfile) => void
  onDialog: (dialog: ProfileDialog) => void
}

/** The profile list both profile menus share: switch, add, manage. */
function ProfileItems({ current, profiles, onSwitch, onDialog }: ProfileMenuProps) {
  return (
    <>
      <MenuGroup aria-label={t('Switch browser profile')}>
        <MenuRadioGroup
          value={current.id}
          onValueChange={(id) => {
            const target = profiles.find((profile) => profile.id === id)

            if (target) onSwitch(target)
          }}
        >
          {profiles.map((profile) => (
            <MenuRadioItem key={profile.id} value={profile.id}>
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate">{profileName(profile)}</span>
                {profile.id === current.id && (
                  <span className="shrink-0 text-[11px] text-tertiary">{t('Current')}</span>
                )}
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuGroup>
      <MenuSeparator />
      <MenuItem
        icon={<Plus className="h-3.5 w-3.5" />}
        onClick={() => {
          if (tooManyProfiles(profiles)) toast.error(TOO_MANY_PROFILES())
          else onDialog('new')
        }}
      >
        {t('New profile')}
      </MenuItem>
      <MenuItem icon={<Settings2 className="h-3.5 w-3.5" />} onClick={() => onDialog('manage')}>
        {t('Manage profiles')}
      </MenuItem>
    </>
  )
}

/** A menu's open state; choosing a profile or a dialog closes it. */
function useProfileMenu({ onSwitch, onDialog }: Pick<ProfileMenuProps, 'onSwitch' | 'onDialog'>) {
  const [open, setOpen] = useState(false)

  return {
    open,
    onOpenChange: (next: boolean) => {
      setOpen(next)
      // Main sends no change event, so the list is read again each time it is shown.
      if (next) void refreshBrowserProfiles()
    },
    onSwitch: (profile: BrowserProfile) => {
      setOpen(false)
      onSwitch(profile)
    },
    onDialog: (dialog: ProfileDialog) => {
      setOpen(false)
      onDialog(dialog)
    },
  }
}

/** The address bar's profile chip, shown once there is more than one profile. */
export function ProfileChip(props: ProfileMenuProps) {
  const { open, onOpenChange, onSwitch, onDialog } = useProfileMenu(props)
  const name = profileName(props.current)

  return (
    <Menu open={open} onOpenChange={onOpenChange}>
      <MenuTrigger
        className="ml-1 flex h-7 max-w-[140px] shrink-0 items-center gap-1.5 rounded px-2 text-[12px] text-secondary hover:bg-state-hover hover:text-main"
        aria-label={t('Profile: {profile}. Open the profile menu.', { profile: name })}
      >
        <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{name}</span>
      </MenuTrigger>
      <MenuContent align="end" className="w-[240px]">
        <ProfileItems {...props} onSwitch={onSwitch} onDialog={onDialog} />
      </MenuContent>
    </Menu>
  )
}

/** The ⋯ menu: profiles, cookie import and screenshots. */
export function BrowserMoreMenu({
  buttonClass,
  pageLoaded,
  onGrab,
  onDraw,
  ...props
}: ProfileMenuProps & {
  buttonClass: string
  pageLoaded: boolean
  onGrab: () => void
  onDraw: () => void
}) {
  const { open, onOpenChange, onSwitch, onDialog } = useProfileMenu(props)

  return (
    <Menu open={open} onOpenChange={onOpenChange}>
      <MenuTrigger className={buttonClass} aria-label={t('More browser options')}>
        <Ellipsis className="h-3.5 w-3.5" aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="end" className="w-[240px]">
        <MenuSubmenu>
          <MenuSubmenuTrigger
            icon={<UserRound className="h-3.5 w-3.5" />}
            chevron={<ChevronRight className="h-3 w-3" />}
          >
            {t('Profile')}
          </MenuSubmenuTrigger>
          <MenuContent align="start" className="w-[240px]">
            <ProfileItems {...props} onSwitch={onSwitch} onDialog={onDialog} />
          </MenuContent>
        </MenuSubmenu>
        <MenuItem icon={<Cookie className="h-3.5 w-3.5" />} onClick={() => onDialog('import')}>
          {t('Import cookies')}
        </MenuItem>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>{t('Screenshot')}</MenuGroupLabel>
          <MenuItem
            icon={<Scan className="h-3.5 w-3.5" />}
            disabled={!pageLoaded}
            title={pageLoaded ? undefined : t('Open a page first, then grab an element.')}
            onClick={onGrab}
          >
            {t('Grab page element')}
          </MenuItem>
          <MenuItem
            icon={<PenLine className="h-3.5 w-3.5" />}
            disabled={!pageLoaded}
            onClick={onDraw}
          >
            {t('Draw on screenshot')}
          </MenuItem>
        </MenuGroup>
      </MenuContent>
    </Menu>
  )
}

export function BrowserProfileDialogs({
  dialog,
  profileId,
  onClose,
  onCreated,
}: {
  dialog: ProfileDialog | null
  /** The tab's bound profile, which import starts on; null while it is not ready. */
  profileId: string | null
  onClose: () => void
  onCreated: (created: BrowserProfile) => void
}) {
  if (dialog === 'new') return <ProfileNameDialog onClose={onClose} onCreated={onCreated} />
  if (dialog === 'manage') return <ManageProfilesDialog onClose={onClose} />
  if (dialog === 'import' && profileId) {
    return <ImportCookiesDialog profileId={profileId} onClose={onClose} />
  }

  return null
}
