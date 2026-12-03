import clsx from 'clsx'
import { MessageSquareReply } from 'lucide-react'
import { useState } from 'react'

import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { t } from '../../i18n'
import { draftReplyPrompt } from '../outputs/feedActions'
import { SendToBotButton } from '../outputs/FeedButtons'
import { platformLabel, safeHref } from '../outputs/outputFormat'
import { ExternalLink } from '../outputs/Pill'

import { entryKey, monogram } from './studioModel'

import type { StudioEntry } from './studioModel'
import type { OpenAgentChat } from '../schema'

const stamp = (item: StudioEntry['item']) => {
  const at = item.publishedAt ?? item.scheduledAt

  return at ? relativeTimeFromNow(at) : null
}

/** Comments and messages as a two-pane reader: the list on the left, the open thread on the right. */
export function InboxSurface({
  entries,
  onAction,
}: {
  entries: StudioEntry[]
  onAction: (entry: StudioEntry) => OpenAgentChat
}) {
  const [openKey, setOpenKey] = useState(() =>
    entries.length > 0 ? entryKey(entries.find((e) => e.item.unread) ?? entries[0]) : null,
  )
  const open = entries.find((e) => entryKey(e) === openKey) ?? null

  return (
    <div className="flex min-h-0 flex-1">
      <ul className="w-[360px] shrink-0 divide-y divide-line-control/70 overflow-y-auto border-r border-line-control/70">
        {entries.map((entry) => {
          const { item } = entry
          const key = entryKey(entry)

          return (
            <li key={key}>
              <button
                type="button"
                aria-pressed={key === openKey}
                onClick={() => setOpenKey(key)}
                className="flex w-full gap-3 px-4 py-3 text-left outline-none transition-colors duration-[120ms] hover:bg-state-hover focus-visible:bg-state-hover aria-pressed:bg-state-selected"
              >
                <span className="relative mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-[11px] font-semibold text-secondary">
                  {monogram(item.author)}
                  {item.unread && (
                    <span
                      role="img"
                      aria-label={t('Unread')}
                      className="absolute -left-1 top-0 size-2 rounded-full bg-status-attention ring-2 ring-surface-sheet"
                    />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span
                      className={clsx(
                        'truncate text-[13px] text-main',
                        item.unread ? 'font-semibold' : 'font-medium',
                      )}
                    >
                      {item.author ?? item.title}
                    </span>
                    <span className="shrink-0 text-[11px] text-tertiary">
                      {platformLabel(item.channel)}
                    </span>
                    <span className="ml-auto shrink-0 text-[11px] tabular-nums text-tertiary">
                      {stamp(item)}
                    </span>
                  </span>
                  <span className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-secondary">
                    {item.summary ?? item.title}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {open && <Thread key={entryKey(open)} entry={open} act={onAction(open)} />}
    </div>
  )
}

function Thread({ entry, act }: { entry: StudioEntry; act: OpenAgentChat }) {
  const { item } = entry
  const href = safeHref(item.url)

  return (
    <article className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-line-control/70 px-6 py-4">
        <span className="flex size-9 items-center justify-center rounded-full bg-surface-sunken text-[12px] font-semibold text-secondary">
          {monogram(item.author)}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-semibold text-main">
            {item.author ?? item.title}
          </span>
          <span className="block text-[12px] text-tertiary">
            {[platformLabel(item.channel), stamp(item)].filter(Boolean).join(' · ')}
          </span>
        </span>
        {href && (
          <ExternalLink
            href={href}
            className="ml-auto text-[12px] font-medium text-secondary hover:text-main"
          >
            {t('Open source')}
          </ExternalLink>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {item.author && <p className="text-[12px] text-tertiary">{item.title}</p>}
        <p className="mt-2 max-w-[62ch] text-[14px] leading-relaxed text-main">
          {item.summary ?? item.title}
        </p>
      </div>
      <footer className="flex items-center gap-3 border-t border-line-control/70 px-6 py-4">
        <p className="flex-1 text-[12px] text-tertiary">
          {t('Your Bot drafts the reply in your brand voice and leaves it for you to send.')}
        </p>
        <SendToBotButton
          variant="primary"
          prompt={() => draftReplyPrompt(item)}
          onAction={act}
          icon={<MessageSquareReply className="size-3.5" />}
        >
          {t('Reply with Bot')}
        </SendToBotButton>
      </footer>
    </article>
  )
}
