import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { connectorToolsQuery } from '../../lib/query/connectors'

import type { PersonalCredentialProvider } from '../../types'

/** A catalog service's tools, read only when asked, page by page, with what the server allows. */
export function ServiceTools({
  teamId,
  provider,
}: {
  teamId: string
  provider: PersonalCredentialProvider
}) {
  const [shown, setShown] = useState(false)
  const listId = useId()
  const disclosure = useRef<HTMLButtonElement>(null)
  // The control a keyboard user pressed to read more; if that read removes it (the last page,
  // or a retry that worked), focus moves back to the disclosure instead of the page root.
  const pressed = useRef<HTMLButtonElement | null>(null)
  const tools = useInfiniteQuery({ ...connectorToolsQuery(teamId, provider), enabled: shown })

  useEffect(() => {
    if (tools.isFetching || !pressed.current) return
    if (!pressed.current.isConnected) disclosure.current?.focus()
    pressed.current = null
  }, [tools.isFetching, tools.hasNextPage, tools.isError])

  const entries = tools.data?.pages.flatMap((page) => page.entries) ?? []
  // What the server allows for each tool; a denied one says so rather than vanishing.
  const availability = (value: string) =>
    value === 'allowed'
      ? t('Allowed')
      : value === 'approval_required'
        ? t('Approval required')
        : t('Unavailable')
  // Reads stay keyboard-reachable while running: the control is never disabled out from under
  // its focus; a press during a read is ignored instead.
  const read = (event: { currentTarget: HTMLButtonElement }, run: () => Promise<unknown>) => {
    if (tools.isFetching) return
    pressed.current = event.currentTarget
    void run()
  }

  return (
    <section className="mt-6">
      {/* One disclosure that stays put, open or closed, so focus never falls off the page. */}
      <h2 className="mb-2 text-[13px] font-medium text-main">
        <Button
          ref={disclosure}
          variant="ghost"
          size="sm"
          aria-expanded={shown}
          aria-controls={listId}
          onClick={() => setShown(!shown)}
        >
          {t('Tools')}
        </Button>
      </h2>
      <div id={listId} hidden={!shown}>
        {shown && tools.isPending && <p role="status">{t('Loading…')}</p>}
        {shown && tools.isError && !tools.data && (
          <Button
            variant="secondary"
            size="sm"
            aria-disabled={tools.isFetching}
            onClick={(event) => read(event, () => tools.refetch())}
          >
            {t('Retry')}
          </Button>
        )}
        <ul className="space-y-1">
          {entries.map((tool) => (
            <li key={tool.slug} className="flex items-baseline justify-between gap-3 text-[12.5px]">
              <span className="min-w-0">
                <span className="block truncate text-main" title={tool.description || undefined}>
                  {tool.name}
                </span>
                {tool.availability !== 'allowed' && tool.availability !== 'approval_required' && (
                  <span className="block text-[11.5px] text-tertiary">
                    {t("Bots can't run this action.")}
                  </span>
                )}
              </span>
              <span className="flex-none text-tertiary">{availability(tool.availability)}</span>
            </li>
          ))}
        </ul>
        {shown && tools.isFetchNextPageError ? (
          <Button
            variant="secondary"
            size="sm"
            aria-disabled={tools.isFetching}
            onClick={(event) => read(event, () => tools.fetchNextPage())}
          >
            {t('Retry')}
          </Button>
        ) : (
          shown &&
          tools.hasNextPage && (
            <Button
              variant="ghost"
              size="sm"
              aria-disabled={tools.isFetchingNextPage}
              onClick={(event) => read(event, () => tools.fetchNextPage())}
            >
              {tools.isFetchingNextPage ? t('Loading…') : t('Load more')}
            </Button>
          )
        )}
      </div>
    </section>
  )
}
