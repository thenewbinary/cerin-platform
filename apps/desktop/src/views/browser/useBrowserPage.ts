import { useEffect, useRef, useState } from 'react'

import { registerBrowserView } from '../../app/workspace/watchedDockTabs'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { BROWSER_HOME_URL, normalizeBrowserUrl } from '../../lib/browserUrl'

import { localPreviewRecorder } from './localPreviewRecorder'
import { focusOpenedPage } from './pageFocus'

import type { WebviewTag } from 'electron'

/**
 * Mounts the tab's webview in `partition` and tracks its page: address, title,
 * history buttons, loading and errors. No partition, no webview.
 */
export function useBrowserPage({
  hostRef,
  viewRef,
  partition,
  url,
  onNavigate,
  isActive,
  tabId,
  teamId,
  resetComments,
  resetGrab,
}: {
  hostRef: React.RefObject<HTMLDivElement | null>
  viewRef: React.RefObject<WebviewTag | null>
  partition: string | null
  url?: string
  onNavigate?: (url: string) => void
  isActive: boolean
  tabId: string
  teamId: string
  /** Stable: a new document drops comment mode and any pick along with the old page. */
  resetComments: () => void
  resetGrab: () => void
}) {
  const [initialUrl] = useState(() => normalizeBrowserUrl(url ?? BROWSER_HOME_URL))
  const lastUrl = useRef(initialUrl)
  const onNavigateRef = useRef(onNavigate)

  useEffect(() => {
    onNavigateRef.current = onNavigate
  }, [onNavigate])
  const activeRef = useRef(isActive)

  useEffect(() => {
    activeRef.current = isActive
  }, [isActive])
  const userId = useCurrentUser()?.id
  const previewRef = useRef<ReturnType<typeof localPreviewRecorder> | null>(null)
  const [address, setAddress] = useState(initialUrl)
  const [title, setTitle] = useState(t('Browser'))
  const [nav, setNav] = useState({ back: false, forward: false })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  /** The page's web contents ID, which the extension host knows the tab by. */
  const [guestId, setGuestId] = useState<number | null>(null)
  const [pageLoaded, setPageLoaded] = useState(false)

  useEffect(() => {
    const host = hostRef.current

    if (!host || !partition) return
    const view = document.createElement('webview')

    // The partition is fixed once the page attaches, so it goes in before the
    // address; a profile switch mounts a new webview at the same page.
    view.setAttribute('partition', partition)
    view.setAttribute('src', lastUrl.current)
    view.setAttribute('allowpopups', '')
    view.setAttribute('webpreferences', 'sandbox=yes,contextIsolation=yes')
    view.style.cssText = 'width:100%;height:100%;display:flex'
    const preview = localPreviewRecorder(view, userId ? { userId, teamId } : undefined)

    previewRef.current = preview

    const sync = () => {
      const currentUrl = view.getURL()

      if (/^https?:\/\//i.test(currentUrl)) {
        lastUrl.current = currentUrl
        setAddress(currentUrl)
        onNavigateRef.current?.(currentUrl)
      }
      setPageLoaded(/^https?:\/\//i.test(currentUrl))
      setNav({ back: view.canGoBack(), forward: view.canGoForward() })
    }
    const onDocument = () => {
      resetComments()
      resetGrab()
      sync()
    }
    const onInPage = (event: Electron.DidNavigateInPageEvent) => {
      if (!event.isMainFrame) return
      sync()
      void preview.navigatedInPage(activeRef.current)
    }
    let unregister: (() => void) | undefined
    const onReady = () => {
      unregister?.()
      unregister = registerBrowserView(tabId, view)
      setReady(true)
      setGuestId(view.getWebContentsId())
      view.setZoomFactor(1)
      sync()
    }
    const onStart = () => {
      preview.invalidate()
      setLoading(true)
      setError(null)
    }
    const onStop = () => {
      setLoading(false)
      sync()
    }
    const onFail = (event: Electron.DidFailLoadEvent) => {
      if (event.isMainFrame && event.errorCode !== -3) {
        setError(event.errorDescription)
        setLoading(false)
      }
    }
    const onTitle = (event: Electron.PageTitleUpdatedEvent) => {
      setTitle(event.title || t('Browser'))
    }

    view.addEventListener('dom-ready', onReady)
    view.addEventListener('did-navigate', onDocument)
    view.addEventListener('did-navigate-in-page', onInPage)
    view.addEventListener('did-start-loading', onStart)
    view.addEventListener('did-stop-loading', onStop)
    view.addEventListener('did-fail-load', onFail)
    view.addEventListener('page-title-updated', onTitle)
    host.appendChild(view)
    viewRef.current = view
    if (activeRef.current) focusOpenedPage(view, document)

    return () => {
      unregister?.()
      preview.dispose()
      previewRef.current = null
      view.removeEventListener('dom-ready', onReady)
      view.removeEventListener('did-navigate', onDocument)
      view.removeEventListener('did-navigate-in-page', onInPage)
      view.removeEventListener('did-start-loading', onStart)
      view.removeEventListener('did-stop-loading', onStop)
      view.removeEventListener('did-fail-load', onFail)
      view.removeEventListener('page-title-updated', onTitle)
      view.remove()
      viewRef.current = null
      setReady(false)
      setGuestId(null)
      setPageLoaded(false)
      resetComments()
      resetGrab()
    }
  }, [hostRef, partition, resetComments, resetGrab, tabId, teamId, userId, viewRef])

  useEffect(() => {
    if (isActive && ready && !loading && !error) void previewRef.current?.capture()
  }, [error, isActive, loading, ready])

  useEffect(() => {
    if (!url || url === lastUrl.current || !viewRef.current) return
    const next = normalizeBrowserUrl(url)

    lastUrl.current = next
    viewRef.current.src = next
  }, [url, viewRef])

  return { address, setAddress, title, nav, loading, error, setError, ready, guestId, pageLoaded }
}
