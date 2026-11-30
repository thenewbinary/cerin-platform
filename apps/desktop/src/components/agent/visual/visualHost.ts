import { createContext, useMemo, useState } from 'react'

import { scanVisualFences } from './visualFences.ts'

import type { VisualFence } from './visualFences.ts'

/**
 * What a message tells its ```openui-lang code blocks. Present only where a
 * surface opted in (a bot's reply or post); without it every such block is
 * ordinary code.
 */
export type VisualHost = {
  /** The text is still arriving: an open fence is pending, not cut short. */
  streaming: boolean
  /** The part's visual fences, read from its raw text. */
  fences: readonly VisualFence[]
  /** The message streamed in while shown, so a finished visual may fade in once. */
  animate: boolean
  /** The bot's name, for the card's accessible label. */
  author?: string
}

export const VisualHostContext = createContext<VisualHost | null>(null)

/**
 * The context a message gives its visual fences, or null where visuals are
 * off. A reply first shown while it streamed may fade its visual in once; one
 * loaded from history renders still.
 */
export function useVisualHost(
  enabled: boolean,
  text: string,
  streaming: boolean,
  author: string | undefined,
): VisualHost | null {
  const [arrivedLive] = useState(streaming)
  const fences = useMemo(() => (enabled ? scanVisualFences(text) : []), [enabled, text])

  return useMemo(
    () => (enabled ? { streaming, fences, animate: arrivedLive, author } : null),
    [enabled, streaming, fences, arrivedLive, author],
  )
}
