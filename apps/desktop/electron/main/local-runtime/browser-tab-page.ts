import type { WebContents } from 'electron'

export const LOAD_TIMEOUT_MS = 20_000
export const CALL_TIMEOUT_MS = 30_000

export async function unthrottled<T>(contents: WebContents, work: () => Promise<T>): Promise<T> {
  const throttled = contents.getBackgroundThrottling()

  contents.setBackgroundThrottling(false)
  try {
    return await work()
  } finally {
    if (!contents.isDestroyed()) contents.setBackgroundThrottling(throttled)
  }
}

export function loaded(contents: WebContents): Promise<void> {
  if (!contents.isLoading()) return Promise.resolve()

  return new Promise((resolve) => {
    const timer = setTimeout(resolve, LOAD_TIMEOUT_MS)

    contents.once('did-stop-loading', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

export function onPage<T>(
  contents: WebContents,
  work: Promise<T>,
  { untilNavigation = false, ms = CALL_TIMEOUT_MS } = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const fail = (message: string) => {
      stop()
      reject(new Error(message))
    }
    const onNavigation = (_event: unknown, url: string) =>
      fail(
        'The tab navigated to ' +
          url +
          ' before the script finished, so its result is lost. Run eval again on the new page.',
      )
    const onGone = () => fail('The tab closed or crashed during the call.')
    const timer = setTimeout(
      () => fail('The call did not finish within ' + String(ms / 1000) + 's.'),
      ms,
    )
    const stop = () => {
      clearTimeout(timer)
      contents.off('did-navigate', onNavigation)
      contents.off('destroyed', onGone)
      contents.off('render-process-gone', onGone)
    }

    if (untilNavigation) contents.on('did-navigate', onNavigation)
    contents.on('destroyed', onGone)
    contents.on('render-process-gone', onGone)
    work.finally(stop).then(resolve, reject)
  })
}
