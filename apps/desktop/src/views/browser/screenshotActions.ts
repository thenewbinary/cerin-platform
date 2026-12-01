import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

/** A screenshot ready to leave the browser: PNG bytes and the page it came from. */
export type Screenshot = { png: Blob; pageUrl: string }

let saved = 0

async function save(shot: Screenshot): Promise<string | null> {
  saved += 1
  const [path] = await api.savePastedAttachments({
    paths: [],
    files: [
      {
        name: `browser-screenshot-${String(saved)}.png`,
        type: 'image/png',
        bytes: await shot.png.arrayBuffer(),
      },
    ],
  })

  return path ?? null
}

export async function copyScreenshot(shot: Screenshot) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': shot.png })])
    toast.success(t('Screenshot copied to the clipboard.'))
  } catch {
    toast.error(t('Could not copy the screenshot. Save it instead.'))
  }
}

export async function saveScreenshot(shot: Screenshot) {
  const path = await save(shot).catch(() => null)

  if (!path) {
    toast.error(t('Could not save the screenshot. Try again.'))

    return
  }
  toast.success(t('Screenshot saved.'), undefined, {
    action: {
      label: t('Show in folder'),
      onClick: () => void api.fileTransferRevealInFolder(path).catch(() => {}),
    },
  })
}

/**
 * Attaches the screenshot to the agent composer. The composer drops a prompt
 * with no text, so the page address goes with it.
 */
export async function sendScreenshot(
  shot: Screenshot,
  onComment: (text: string, filePaths: string[]) => void,
): Promise<boolean> {
  const path = await save(shot).catch(() => null)

  if (!path) {
    toast.error(t('Could not send the screenshot to chat. Try again.'))

    return false
  }
  onComment(`${shot.pageUrl}\n\n`, [path])
  toast.success(t('Screenshot attached to the chat.'))

  return true
}
