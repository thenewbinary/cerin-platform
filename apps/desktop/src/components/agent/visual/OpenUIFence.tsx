import { Component, Suspense, lazy, useContext, useMemo } from 'react'
import { CodeBlock, CodeBlockCopyButton } from 'streamdown'

import { gatePartialVisual, gateVisual } from './openuiGate.ts'
import { VisualFallback, VisualPending } from './VisualFallback.tsx'
import { visualFenceRole } from './visualFences.ts'
import { VisualHostContext } from './visualHost.ts'

import type { VisualElement } from './openuiGate.ts'
import type { ComponentType, ReactNode } from 'react'
import type { CustomRendererProps } from 'streamdown'

type VisualModule = {
  default: ComponentType<{ body: string; admitted: { tree: VisualElement; statements: number } }>
}

/** Keeps a renderer or lazy-load failure inside the block; the rest of the reply still shows. */
class VisualBoundary extends Component<{ body: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? (
      <VisualFallback reason="invalid" body={this.props.body} />
    ) : (
      this.props.children
    )
  }
}

/** The fence as ordinary code, as Streamdown would show it with no renderer registered. */
function LiteralCode({
  code,
  language,
  isIncomplete,
}: {
  code: string
  language: string
  isIncomplete: boolean
}) {
  return (
    <CodeBlock code={code} language={language} isIncomplete={isIncomplete} lineNumbers={false}>
      <CodeBlockCopyButton />
    </CodeBlock>
  )
}

// OpenUI and the charts download only when a message has a visual.
const OpenUIVisual = lazy((): Promise<VisualModule> => import('./OpenUIVisual.tsx'))

/**
 * Streamdown's renderer for ```openui-lang blocks. A block renders as a visual
 * only on a surface that opted in, only as the part's one visual fence, and
 * only once the host gate admits it; anything else is literal code or a
 * fallback, never a partial card.
 */
export function OpenUIFence({ code, isIncomplete, language, meta }: CustomRendererProps) {
  const host = useContext(VisualHostContext)
  const role = host && !meta ? visualFenceRole(code, host.fences) : ({ kind: 'literal' } as const)
  const fence = role.kind === 'visual' ? role.fence : null
  const growing = Boolean(fence && host?.streaming && (isIncomplete || !fence.closed))
  const body = fence?.body ?? ''
  const gate = useMemo(
    () => (fence && fence.closed && !growing ? gateVisual(body) : null),
    [fence, growing, body],
  )

  if (!fence) return <LiteralCode code={code} language={language} isIncomplete={isIncomplete} />
  if (growing) {
    const partial = gatePartialVisual(body)

    return partial.ok ? <VisualPending /> : <VisualFallback reason={partial.reason} body={body} />
  }
  if (!fence.closed || !gate) return <VisualFallback reason="incomplete" body={body} />
  if (!gate.ok) return <VisualFallback reason={gate.reason} body={body} />

  return (
    <VisualBoundary key={body} body={body}>
      <Suspense fallback={<VisualPending />}>
        <OpenUIVisual body={body} admitted={gate} />
      </Suspense>
    </VisualBoundary>
  )
}
