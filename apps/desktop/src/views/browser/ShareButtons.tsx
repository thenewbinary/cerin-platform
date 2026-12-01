import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { copyScreenshot, saveScreenshot, sendScreenshot } from './screenshotActions'

import type { Screenshot } from './screenshotActions'

export type SendTo = (text: string, filePaths: string[]) => void

/** Copy, Save and Send to chat for one screenshot, disabled while one runs. */
export function ShareButtons({
  take,
  onComment,
  onSent,
}: {
  /** The image to share, or null when it could not be prepared. */
  take: () => Promise<Screenshot | null>
  onComment?: SendTo
  onSent: () => void
}) {
  const [busy, setBusy] = useState(false)
  const run = (action: (shot: Screenshot) => Promise<unknown>) => async () => {
    setBusy(true)
    try {
      const shot = await take()

      if (shot) await action(shot)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        disabled={busy}
        onClick={() => void run(copyScreenshot)()}
      >
        {t('Copy')}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        disabled={busy}
        onClick={() => void run(saveScreenshot)()}
      >
        {t('Save')}
      </Button>
      {onComment && (
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            void run(async (shot) => {
              if (await sendScreenshot(shot, onComment)) onSent()
            })()
          }
        >
          {t('Send to chat')}
        </Button>
      )}
    </>
  )
}
