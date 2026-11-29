import { useCallback, useEffect, useRef, useState } from 'react'

import type { ServiceDetailTarget } from './ConnectorServiceDetail'
import type { RefObject } from 'react'

/**
 * The open service detail, and where focus goes when it closes: back to the row it was opened
 * from, or the search field when that row is no longer on the page.
 */
export function useServiceDetail(page: RefObject<HTMLElement | null>) {
  const [detail, setDetail] = useState<ServiceDetailTarget | null>(null)
  const returnFocus = useRef<string | null>(null)

  useEffect(() => {
    if (detail || !returnFocus.current) return
    const id = returnFocus.current

    returnFocus.current = null
    const row = page.current?.querySelector<HTMLElement>(`[data-service-row="${CSS.escape(id)}"]`)
    const search = page.current?.querySelector<HTMLElement>('input[aria-label]')

    ;(row ?? search)?.focus()
  }, [detail, page])

  const close = useCallback(() => setDetail(null), [])
  const open = useCallback((target: ServiceDetailTarget, from: string) => {
    returnFocus.current = from
    setDetail(target)
  }, [])

  return { detail, close, open }
}
