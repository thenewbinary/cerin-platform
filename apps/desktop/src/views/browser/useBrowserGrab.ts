import { useCallback, useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import {
  commentModeScript,
  elementCrop,
  EXIT_COMMENT_MODE_SCRIPT,
  grabArea,
  parsePick,
} from '../../lib/browserAnnotate'
import { cropPng } from '../../lib/screenshotCanvas'

import type { Screenshot } from './screenshotActions'
import type { PickedElement } from '../../lib/browserAnnotate'
import type { WebviewTag } from 'electron'
import type { RefObject } from 'react'

/** Removes the highlight, then waits two frames so the capture shows the page without it. */
const CLEAR_OVERLAY_SCRIPT = `${EXIT_COMMENT_MODE_SCRIPT}; new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`

export type ScreenshotDialog = { shot: Screenshot; mode: 'preview' | 'draw' }

/** The whole visible page, or one picked element cut to its painted box. */
async function capture(
  view: WebviewTag,
  element?: { rect: PickedElement['rect']; area: PickedElement['rect'] },
): Promise<Blob | null> {
  try {
    const image = await view.capturePage(element?.area)

    if (image.isEmpty()) return null
    const png = new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' })

    if (!element) return png
    const size = image.getSize()
    const box = elementCrop(element.rect, element.area, size.width / element.area.width, size)

    if (!box) return null

    return box.width === size.width && box.height === size.height ? png : await cropPng(png, box)
  } catch {
    return null
  }
}

function pageUrl(view: WebviewTag | null): string | null {
  const url = view?.getURL() ?? ''

  return /^https?:\/\//i.test(url) ? url : null
}

/**
 * Grab page element and Draw on screenshot. Picking reuses comment mode's page
 * script, which only reports the clicked element's box; the capture itself is
 * taken by the host from that box. `before` ends comment mode, which shares
 * the page script.
 */
export function useBrowserGrab(viewRef: RefObject<WebviewTag | null>, before: () => void) {
  const [picking, setPicking] = useState(false)
  const [dialog, setDialog] = useState<ScreenshotDialog | null>(null)
  // Bumped whenever picking ends, so a pick from an earlier document never lands.
  const session = useRef(0)

  const reset = useCallback(() => {
    session.current += 1
    setPicking(false)
  }, [])

  const cancel = useCallback(() => {
    void viewRef.current?.executeJavaScript(EXIT_COMMENT_MODE_SCRIPT).catch(() => {})
    reset()
  }, [reset, viewRef])

  useEffect(() => {
    if (!picking) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel()
    }

    window.addEventListener('keydown', onKey)

    return () => window.removeEventListener('keydown', onKey)
  }, [cancel, picking])

  const grab = () => {
    const view = viewRef.current

    if (!view || !pageUrl(view)) {
      toast.error(t('Open a page first, then grab an element.'))

      return
    }
    before()
    setDialog(null)
    session.current += 1
    const current = session.current

    setPicking(true)
    // Keyboard focus belongs in the page so Esc reaches the picker.
    view.focus()
    view.executeJavaScript(commentModeScript()).then(
      async (raw: unknown) => {
        if (current !== session.current) return
        const picked = parsePick(raw)

        // Null is Esc in the page; the picker has already gone.
        if (!picked) {
          setPicking(false)

          return
        }
        await view.executeJavaScript(CLEAR_OVERLAY_SCRIPT).catch(() => {})
        if (current !== session.current) return
        setPicking(false)
        const area = grabArea(picked.rect, { width: view.clientWidth, height: view.clientHeight })

        if (!area) {
          toast.error(t('Could not capture that element. Try another one.'))

          return
        }
        const png = await capture(view, { rect: picked.rect, area })

        if (current !== session.current) return
        if (!png) {
          toast.error(t('Could not take a screenshot of this page. Reload it and try again.'))

          return
        }
        setDialog({ shot: { png, pageUrl: pageUrl(view) ?? '' }, mode: 'preview' })
      },
      () => {
        if (current === session.current) setPicking(false)
      },
    )
  }

  const drawPage = async () => {
    const view = viewRef.current
    const url = pageUrl(view)
    const failed = () =>
      toast.error(t('Could not take a screenshot of this page. Reload it and try again.'))

    // The menu offers Draw only on a loaded page; this is the race where it just left.
    if (!view || !url) {
      failed()

      return
    }
    before()
    reset()
    const current = session.current

    await view.executeJavaScript(CLEAR_OVERLAY_SCRIPT).catch(() => {})
    if (current !== session.current) return
    const png = await capture(view)

    if (current !== session.current) return
    if (!png) {
      failed()

      return
    }
    setDialog({ shot: { png, pageUrl: url }, mode: 'draw' })
  }

  return {
    picking,
    dialog,
    grab,
    drawPage,
    cancel,
    reset,
    draw: () => setDialog((open) => open && { ...open, mode: 'draw' }),
    close: () => setDialog(null),
  }
}
