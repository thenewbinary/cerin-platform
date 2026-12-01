import clsx from 'clsx'
import { Eraser, Pen, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { paint, toImagePoint } from '../../lib/screenshotCanvas'

import { ShareButtons } from './ShareButtons'

import type { Screenshot } from './screenshotActions'
import type { SendTo } from './ShareButtons'
import type { Stroke } from '../../lib/screenshotCanvas'

/** An image ref shown `blob` through an object URL that lives exactly as long as the effect that made it. */
function useBlobImage(blob: Blob) {
  const image = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const url = URL.createObjectURL(blob)

    if (image.current) image.current.src = url

    return () => URL.revokeObjectURL(url)
  }, [blob])

  return image
}

/** What a grabbed element looks like, and what to do with it. Mount it to open it. */
export function ScreenshotPreview({
  shot,
  onClose,
  onDraw,
  onGrabAnother,
  onComment,
}: {
  shot: Screenshot
  onClose: () => void
  onDraw: () => void
  onGrabAnother: () => void
  onComment?: SendTo
}) {
  const image = useBlobImage(shot.png)

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Captured. Choose what to do with it.')}
      width={640}
      footer={
        <div className="flex flex-wrap justify-between gap-2 px-5 py-3">
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={onGrabAnother}>
              {t('Grab another')}
            </Button>
            <Button variant="ghost" size="sm" onClick={onDraw}>
              {t('Draw on it')}
            </Button>
          </div>
          <div className="flex gap-2">
            <ShareButtons
              take={() => Promise.resolve(shot)}
              onComment={onComment}
              onSent={onClose}
            />
          </div>
        </div>
      }
    >
      <div className="px-5 py-4">
        <img
          ref={image}
          alt=""
          draggable={false}
          className="mx-auto max-h-[60vh] max-w-full rounded border border-line-control object-contain"
        />
      </div>
    </Modal>
  )
}

/**
 * Draw on a screenshot with a pen, then copy, save or send the marked-up copy.
 * Export goes through the canvas only: if that fails nothing leaves, and the
 * unmarked original is never sent in its place. Mount it to open it.
 */
export function ScreenshotAnnotator({
  shot,
  onClose,
  onComment,
}: {
  shot: Screenshot
  onClose: () => void
  onComment?: SendTo
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [image, setImage] = useState<ImageBitmap | null>(null)
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const live = useRef<Stroke | null>(null)
  const [discarding, setDiscarding] = useState(false)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    let bitmap: ImageBitmap | null = null
    let current = true

    createImageBitmap(shot.png).then(
      (loaded) => {
        bitmap = loaded
        if (current) setImage(loaded)
        else loaded.close()
      },
      () => {
        if (!current) return
        toast.error(
          t('Could not prepare the drawing, so nothing was saved, copied or sent. Try again.'),
        )
        onCloseRef.current()
      },
    )

    return () => {
      current = false
      bitmap?.close()
    }
  }, [shot.png])

  const repaint = (extra?: Stroke) => {
    const context = canvasRef.current?.getContext('2d')

    if (context && image) paint(context, image, extra ? [...strokes, extra] : strokes)
  }

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d')

    if (context && image) paint(context, image, strokes)
  }, [image, strokes])

  const pointAt = (event: React.PointerEvent<HTMLCanvasElement>) =>
    image ? toImagePoint(event, event.currentTarget.getBoundingClientRect(), image) : null

  const take = async (): Promise<Screenshot | null> => {
    const canvas = canvasRef.current
    const png = canvas
      ? await new Promise<Blob | null>((resolve) => {
          try {
            canvas.toBlob(resolve, 'image/png')
          } catch {
            resolve(null)
          }
        })
      : null

    if (!png) {
      toast.error(
        t('Could not prepare the drawing, so nothing was saved, copied or sent. Try again.'),
      )

      return null
    }

    return { png, pageUrl: shot.pageUrl }
  }

  const close = () => {
    if (strokes.length > 0) setDiscarding(true)
    else onClose()
  }

  return (
    <>
      <Modal
        open
        onClose={close}
        closeOnBackdrop={false}
        title={t('Draw on screenshot')}
        description={t('Draw on the screenshot. Then save, copy or send it.')}
        width={760}
        footer={
          <div className="flex flex-wrap justify-between gap-2 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={close}>
              {t('Cancel')}
            </Button>
            <div className="flex gap-2">
              <ShareButtons take={take} onComment={onComment} onSent={onClose} />
            </div>
          </div>
        }
      >
        <div className="flex flex-col gap-3 px-5 py-4">
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" aria-pressed className="gap-1.5 bg-state-selected">
              <Pen className="h-3.5 w-3.5" aria-hidden="true" />
              {t('Pen')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5"
              aria-label={t('Undo last stroke')}
              disabled={strokes.length === 0}
              onClick={() => setStrokes((current) => current.slice(0, -1))}
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t('Undo')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5"
              aria-label={t('Clear all drawing')}
              disabled={strokes.length === 0}
              onClick={() => setStrokes([])}
            >
              <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
              {t('Clear')}
            </Button>
          </div>
          <canvas
            ref={canvasRef}
            width={image?.width ?? 0}
            height={image?.height ?? 0}
            className={clsx(
              'mx-auto max-h-[60vh] max-w-full touch-none rounded border border-line-control',
              image ? 'cursor-crosshair' : 'invisible',
            )}
            onPointerDown={(event) => {
              const point = pointAt(event)

              if (!point || event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              live.current = [point]
              repaint(live.current)
            }}
            onPointerMove={(event) => {
              const point = live.current && pointAt(event)

              if (!live.current || !point) return
              live.current.push(point)
              repaint(live.current)
            }}
            onPointerUp={() => {
              const stroke = live.current

              live.current = null
              if (stroke) setStrokes((current) => [...current, stroke])
            }}
            onPointerCancel={() => {
              live.current = null
              repaint()
            }}
          />
        </div>
      </Modal>
      {discarding && (
        <AppAlertDialog
          open
          title={t('Discard your drawing?')}
          description={t('Your changes will be lost.')}
          confirmLabel={t('Discard')}
          cancelLabel={t('Keep drawing')}
          destructive
          onConfirm={onClose}
          onClose={() => setDiscarding(false)}
        />
      )}
    </>
  )
}
