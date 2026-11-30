import { Renderer } from '@openuidev/react-lang'
import { useCallback, useMemo, useState } from 'react'

import { visualLibrary, openUIAgrees } from './openuiLibrary.ts'
import { VisualFallback } from './VisualFallback.tsx'

import type { VisualElement } from './openuiGate.ts'
import type { OpenUIError } from '@openuidev/react-lang'

/**
 * Renders one admitted, complete visual with OpenUI. Loaded lazily, so
 * OpenUI only downloads when a message has a visual.
 *
 * Read-only by construction: no `onAction`, `toolProvider`, `onStateUpdate`
 * or `initialState`; `publishObservability` is off so the response never
 * reaches OpenUI's global event bus. `onError` only switches to the fallback.
 */
export default function OpenUIVisual({
  body,
  admitted,
}: {
  body: string
  admitted: { tree: VisualElement; statements: number }
}) {
  const agrees = useMemo(() => openUIAgrees(body, admitted), [body, admitted])
  const [failed, setFailed] = useState(false)
  const onError = useCallback((errors: OpenUIError[]) => {
    if (errors.some((error) => error.severity !== 'warning')) setFailed(true)
  }, [])

  if (!agrees || failed) return <VisualFallback reason="invalid" body={body} />

  return (
    <Renderer
      response={body}
      library={visualLibrary}
      isStreaming={false}
      publishObservability={false}
      onError={onError}
    />
  )
}
