import { t } from '../../../i18n'

import { boundedSource } from './openuiGate.ts'

import type { GateFailure } from './openuiGate.ts'

const MESSAGES: Record<GateFailure, () => string> = {
  invalid: () => t('This visual could not be shown. The rest of the reply is unaffected.'),
  incomplete: () => t('This visual stopped before it finished.'),
  tooLarge: () => t('This visual is too large to show.'),
  unsupported: () => t('This visual uses a format Cerin cannot show.'),
}

/**
 * Where a visual could not render: what happened, a plain-text next step (no
 * button: rendering never sends a turn), and the start of its source behind a
 * disclosure. The surrounding reply renders as usual.
 */
export function VisualFallback({ reason, body }: { reason: GateFailure; body: string }) {
  const source = boundedSource(body)

  return (
    <div
      data-openui-fallback={reason}
      className="my-2 rounded-lg border border-line-control px-3 py-2 text-[12.5px]"
    >
      <p className="m-0 text-secondary">{MESSAGES[reason]()}</p>
      <p className="m-0 mt-0.5 text-tertiary">
        {t('Ask the bot to send it again, or to send it as a table.')}
      </p>
      {source.text.trim() && (
        <details className="mt-1.5">
          <summary className="cursor-pointer text-tertiary outline-none hover:text-secondary focus-visible:ring-2 focus-visible:ring-line-focus">
            {t('Code')}
          </summary>
          <pre className="mt-1.5 max-h-60 overflow-auto scrollbar-thin rounded-md bg-state-selected p-2 font-mono text-[12px] whitespace-pre-wrap break-words text-main">
            {source.truncated ? `${source.text}\n…` : source.text}
          </pre>
        </details>
      )}
    </div>
  )
}

/** Shown while a visual's fence is still arriving; nothing partial is drawn. */
export function VisualPending() {
  return (
    <div
      role="status"
      data-openui-pending=""
      className="my-2 flex h-40 items-center justify-center rounded-lg border border-line-control text-[12.5px] text-tertiary"
    >
      <span className="animate-pulse motion-reduce:animate-none">{t('Preparing visual…')}</span>
    </div>
  )
}
