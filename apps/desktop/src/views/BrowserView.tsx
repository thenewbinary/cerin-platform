import clsx from 'clsx'
import {
  ArrowLeft,
  ArrowRight,
  Globe,
  ExternalLink,
  SquareDashedMousePointer,
  RotateCw,
  X,
} from 'lucide-react'
import { useRef, useState } from 'react'

import { api } from '../api'
import { PageMeta } from '../app/pageMeta'
import { closeWorkspaceTab } from '../app/workspace/store/dockBrowserTabs'
import { BrowserLoadingProgress } from '../components/BrowserLoadingProgress'
import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { Tooltip } from '../components/ui/tooltip'
import { useBrowserProfiles } from '../hooks/useBrowserProfiles'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { t } from '../i18n'
import { bindProfile } from '../lib/browserProfiles'
import { normalizeBrowserUrl } from '../lib/browserUrl'

import { BrowserCommentBox } from './browser/BrowserCommentBox'
import { BrowserExtensions } from './browser/BrowserExtensions'
import { BrowserMoreMenu, BrowserProfileDialogs, ProfileChip } from './browser/ProfileMenus'
import { ScreenshotAnnotator, ScreenshotPreview } from './browser/ScreenshotDialogs'
import { useBrowserComments } from './browser/useBrowserComments'
import { useBrowserGrab } from './browser/useBrowserGrab'
import { switchProfile } from './browser/switchProfile'
import { useBrowserPage } from './browser/useBrowserPage'

import type { BrowserProfile } from '../api/browser-profiles'
import type { ProfileDialog } from './browser/ProfileMenus'
import type { WebviewTag } from 'electron'

/** Each mounted dock tab owns its webview and navigation history. */
export function BrowserView({
  teamId,
  url,
  onNavigate,
  onComment,
  profileId,
  onProfileChange,
}: {
  teamId: string
  url?: string
  onNavigate?: (url: string) => void
  /** Receives a page comment for the agent composer, with its screenshot. */
  onComment?: (text: string, filePaths: string[]) => void
  /** The tab's browser profile; absent means Default. */
  profileId?: string
  /** Moves this tab to another profile. */
  onProfileChange: (profileId: string) => void
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<WebviewTag | null>(null)
  const { isActive, tabId } = useWorkspaceTab()
  const comments = useBrowserComments(viewRef, onComment)
  const grab = useBrowserGrab(viewRef, comments.stop)
  const catalog = useBrowserProfiles()
  const binding = bindProfile(catalog, profileId)
  // Main names the partition; a tab never builds one or falls back to Default's.
  const partition = binding.status === 'ready' ? binding.profile.partition : null
  const { address, setAddress, title, nav, loading, error, setError, ready, guestId, pageLoaded } =
    useBrowserPage({
      hostRef,
      viewRef,
      partition,
      url,
      onNavigate,
      isActive,
      tabId,
      teamId,
      resetComments: comments.reset,
      resetGrab: grab.reset,
    })
  const activeProfiles =
    catalog.status === 'ready'
      ? catalog.profiles.filter((profile) => profile.state === 'active')
      : []
  const [profileDialog, setProfileDialog] = useState<ProfileDialog | null>(null)

  const buttonClass =
    'flex h-7 w-7 shrink-0 items-center justify-center rounded text-secondary hover:bg-state-hover hover:text-main disabled:opacity-30'

  if (binding.status === 'blocked') {
    const catalogDown = binding.reason === 'catalog'

    return (
      <PageMeta pageKey="team.browser" title={title} icon={<Globe className="h-3.5 w-3.5" />}>
        <div className="flex h-full min-h-0 w-full items-center justify-center p-6">
          <div role="alert" className="flex max-w-[420px] flex-col items-center gap-3 text-center">
            <h2 className="text-[15px] font-medium text-main">
              {catalogDown
                ? t('Browser profiles are unavailable')
                : t('This tab’s profile is unavailable')}
            </h2>
            <p className="text-[13px] leading-5 text-secondary">
              {catalogDown
                ? t(
                    'Cerin could not load your browser profiles, so it did not open this page. Nothing was changed. Restart Cerin and try again.',
                  )
                : t(
                    'Cerin did not open this page because its profile was deleted or is not ready. Cerin will not open it in a different profile.',
                  )}
            </p>
            <Button variant="secondary" size="sm" onClick={() => closeWorkspaceTab(tabId)}>
              {t('Close tab')}
            </Button>
          </div>
        </div>
      </PageMeta>
    )
  }

  const current = binding.status === 'ready' ? binding.profile : null
  const switchTo = (target: BrowserProfile) => void switchProfile(binding, target, onProfileChange)
  const profileMenu = current && {
    current,
    profiles: activeProfiles,
    onSwitch: switchTo,
    onDialog: setProfileDialog,
  }

  return (
    <PageMeta pageKey="team.browser" title={title} icon={<Globe className="h-3.5 w-3.5" />}>
      <div className="flex h-full min-h-0 w-full flex-col">
        <form
          className="relative flex flex-wrap items-center justify-end gap-1 border-b border-line-control px-2 py-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            const url = normalizeBrowserUrl(address)

            setAddress(url)
            setError(null)
            if (!viewRef.current) return
            viewRef.current.src = url
            // Like Chrome, a committed address hands the keyboard to the page.
            viewRef.current.focus()
          }}
        >
          <button
            type="button"
            className={buttonClass}
            disabled={!nav.back}
            onClick={() => viewRef.current?.goBack()}
            aria-label={t('Back')}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={!nav.forward}
            onClick={() => viewRef.current?.goForward()}
            aria-label={t('Forward')}
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={!ready}
            onClick={() => (loading ? viewRef.current?.stop() : viewRef.current?.reload())}
            aria-label={loading ? t('Stop loading') : t('Reload page')}
          >
            {loading ? <X className="h-3.5 w-3.5" /> : <RotateCw className="h-3.5 w-3.5" />}
          </button>
          <input
            aria-label={t('Search or enter URL')}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            onFocus={(event) => event.target.select()}
            spellCheck={false}
            className="ml-1 h-7 min-w-0 flex-1 basis-32 rounded-md bg-surface-sheet px-2.5 text-xs text-main outline-none focus:ring-1 focus:ring-line-control"
            placeholder={t('Search or enter URL')}
          />
          {profileMenu && activeProfiles.length > 1 && <ProfileChip {...profileMenu} />}
          <BrowserExtensions
            tabId={guestId}
            url={address}
            active={isActive}
            buttonClass={buttonClass}
            viewRef={viewRef}
            profileId={current?.id}
          />
          {onComment && (
            <button
              type="button"
              className={clsx(
                buttonClass,
                'ml-1 outline-none focus-visible:ring-2 focus-visible:ring-line-focus',
                comments.active &&
                  '!bg-state-selected !text-primary ring-1 ring-inset ring-line-focus hover:!bg-state-selected',
              )}
              disabled={!ready || grab.picking}
              onClick={comments.toggle}
              aria-pressed={comments.active}
              aria-label={t('Comment on the page')}
            >
              <SquareDashedMousePointer className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <Tooltip content={t('Open in external browser')} side="bottom">
            <button
              type="button"
              className={buttonClass}
              disabled={!ready}
              onClick={() => {
                const currentUrl = viewRef.current?.getURL()

                if (currentUrl && /^https?:\/\//i.test(currentUrl)) {
                  void api.appOpenExternal(currentUrl).catch(() => {
                    toast.error(t('Could not open the external browser'))
                  })
                }
              }}
              aria-label={t('Open in external browser')}
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
          {profileMenu && (
            <BrowserMoreMenu
              {...profileMenu}
              buttonClass={buttonClass}
              pageLoaded={pageLoaded}
              onGrab={grab.grab}
              onDraw={() => void grab.drawPage()}
            />
          )}
          <BrowserLoadingProgress loading={loading} failed={error !== null} />
        </form>
        {error && (
          <div
            role="alert"
            className="border-b border-error/30 bg-error/10 px-3 py-2 text-xs text-error"
          >
            {t('Could not load this page: {error}. Check the address or reload to retry.', {
              error,
            })}
          </div>
        )}
        <div className="relative min-h-0 flex-1">
          <div ref={hostRef} className="h-full" />
          {grab.picking && (
            <div
              role="status"
              className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-md bg-surface-sheet px-3 py-1.5 text-[12px] text-main shadow-md ring-1 ring-line-control"
            >
              {t('Click an element on the page to capture it. Press Esc to cancel.')}
            </div>
          )}
          {comments.draft && (
            <BrowserCommentBox
              key={comments.draft.selector}
              rect={comments.draft.rect}
              onSave={(note) => void comments.save(note)}
              onCancel={comments.cancel}
            />
          )}
        </div>
      </div>
      <BrowserProfileDialogs
        dialog={profileDialog}
        profileId={current?.id ?? null}
        onClose={() => setProfileDialog(null)}
        onCreated={switchTo}
      />
      {grab.dialog?.mode === 'preview' && (
        <ScreenshotPreview
          shot={grab.dialog.shot}
          onClose={grab.close}
          onDraw={grab.draw}
          onGrabAnother={grab.grab}
          onComment={onComment}
        />
      )}
      {grab.dialog?.mode === 'draw' && (
        <ScreenshotAnnotator shot={grab.dialog.shot} onClose={grab.close} onComment={onComment} />
      )}
    </PageMeta>
  )
}
