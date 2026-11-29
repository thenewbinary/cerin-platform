import { isValidElement } from 'react'

import type { ReactNode } from 'react'

/** The plain text a rendered node shows. */
export function extractText(node: ReactNode): string {
  if (node == null || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractText).join('')
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode } | undefined

    return extractText(props?.children)
  }

  return ''
}
