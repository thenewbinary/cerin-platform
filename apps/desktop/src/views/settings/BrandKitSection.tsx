import { Tabs } from '@base-ui/react/tabs'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Loader2, Pencil } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { businessContextQuery } from '../../lib/query/businessContext'
import { queryKeys } from '../../lib/query/keys'

import { PaletteTile, TypeTile } from './BrandBoard'
import { ContextStrip, LogoTile, VoiceTile } from './BrandBoardMore'
import { BrandInspector } from './BrandInspector'
import {
  editCounts,
  isDirty,
  mergeExtractedDraft,
  toDraft,
  toInput,
  unsavedDrafts,
} from './brandKit'
import { BrandKitExtractBar } from './BrandKitExtractBar'
import { QuickSetupBanner } from './BrandKitQuickSetup'
import { BusinessContextPanel } from './BusinessContextPanel'
import { LoadFailed } from './shared'
import { useBrandKitQuickSetup } from './useBrandKitQuickSetup'

import type { BrandSection } from './BrandBoard'
import type { BrandKitDraft } from './brandKit'
import type { AtlasTeam } from '../../types'
import type { BusinessContextRecord } from '../../types/business-context'

type Tab = 'board' | 'context'

/** The team's company profile, brand kit and voice, which every Bot on the team writes with. */
export function BrandKitSection({
  team,
  onOpenAgentChat,
}: {
  team: AtlasTeam | undefined
  onOpenAgentChat?: (prompt: string, options?: { send?: boolean }) => void
}) {
  const teamId = team?.id ?? ''
  const query = useQuery({ ...businessContextQuery(teamId), enabled: Boolean(teamId) })
  const queryClient = useQueryClient()
  const record = query.data?.context ?? null
  // The record the draft was last loaded from; a new record only replaces a draft the user
  // holds no edit in, and an edit kept in `unsavedDrafts` outlives the record it was made on.
  const [base, setBase] = useState<BusinessContextRecord | null | undefined>(undefined)
  const [draft, setDraft] = useState<BrandKitDraft>(() => toDraft(null))
  const mutationKey = ['brand-kit-save', teamId]
  // Counted in the shared cache, so a save started before leaving still counts after coming back.
  const saving = useIsMutating({ mutationKey }) > 0
  const dirty = base !== undefined && isDirty(draft, base)
  const [tab, setTab] = useState<Tab>('board')
  const [inspector, setInspector] = useState<{ open: boolean; section: BrandSection }>({
    open: false,
    section: 'identity',
  })
  // Opens by itself only for an empty kit, where importing is the fastest start.
  const [importing, setImporting] = useState<boolean | null>(null)
  const importOpen = importing ?? (base !== undefined && !base?.companyName && !base?.websiteUrl)

  if (query.data && record !== base && (!dirty || !isDirty(draft, record))) {
    setBase(record)
    setDraft(unsavedDrafts.get(teamId) ?? toDraft(record))
  }

  const save = useMutation({
    mutationKey,
    mutationFn: ({ next }: { next: BrandKitDraft; seq: number }) =>
      api.atlasSaveBusinessContext(teamId, toInput(next, base ?? null)),
    onSuccess: (response, { seq }) => {
      queryClient.setQueryData(queryKeys.businessContext(teamId), response)
      setBase(response.context)
      // A newer edit stays stored, so it survives leaving before the save lands.
      if ((editCounts.get(teamId) ?? 0) === seq) {
        unsavedDrafts.delete(teamId)
        setDraft(toDraft(response.context))
      }
      toast.success(t('Brand kit saved'))
    },
    onError: (err) => toast.apiError(t('Couldn’t save the brand kit'), err),
  })

  // While a save is in flight the draft is kept even when it matches the old record:
  // the save may replace that record after this view is gone.
  useEffect(() => {
    if (base === undefined) return
    if (dirty || saving) unsavedDrafts.set(teamId, draft)
    else unsavedDrafts.delete(teamId)
  }, [teamId, base, draft, dirty, saving])

  const edit = (next: (current: BrandKitDraft) => BrandKitDraft) => {
    editCounts.set(teamId, (editCounts.get(teamId) ?? 0) + 1)
    setDraft(next)
  }
  const update = (patch: Partial<BrandKitDraft>) => edit((current) => ({ ...current, ...patch }))
  const inspect = (section: BrandSection) => setInspector({ open: true, section })
  // `unsavedDrafts` holds the latest edited draft, including edits typed while setup ran;
  // the new kit only fills what those edits left blank.
  const quickSetup = useBrandKitQuickSetup(teamId, (context) => {
    const mine = unsavedDrafts.get(teamId)
    const next = mine ? keepEdits(mine, context) : toDraft(context)

    setBase(context)
    setDraft(next)
    if (mine && isDirty(next, context)) unsavedDrafts.set(teamId, next)
    else unsavedDrafts.delete(teamId)
  })

  // Only fills the form: nothing is stored until the user reviews it and saves.
  const extract = useMutation({
    mutationFn: (url: string) => api.atlasExtractBusinessContext(teamId, url, false),
    onSuccess: (result, url) => {
      edit((current) =>
        mergeExtractedDraft(current, {
          ...result.draft,
          websiteUrl: result.draft.websiteUrl ?? url,
        }),
      )
      toast.success(t('Filled in from the website'), t('Review the details, then save.'))
    },
    onError: (err) => toast.apiError(t('Couldn’t read that website'), err),
  })

  return (
    <Tabs.Root value={tab} onValueChange={(value: Tab) => setTab(value)}>
      <header className="mb-6 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b border-line-control/70 pb-4 xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className="min-w-0">
          <h1 className="truncate text-[20px] font-semibold text-main">
            {draft.companyName.trim() || t('Brand Kit & Business')}
          </h1>
          <p className="mt-0.5 truncate text-[13px] text-tertiary">
            {[t('Shared with every Bot on your team'), siteName(draft.websiteUrl)]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <Tabs.List className="order-last col-span-2 flex justify-self-center rounded-full bg-surface-sunken p-0.5 xl:order-none xl:col-span-1">
          <Tabs.Tab value="board" className={PILL}>
            {t('Brand Board')}
          </Tabs.Tab>
          <Tabs.Tab value="context" className={PILL}>
            {t('Business Context')}
          </Tabs.Tab>
        </Tabs.List>
        {query.data && (
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-expanded={importOpen}
              onClick={() => setImporting(!importOpen)}
            >
              {t('Import from URL')}
              <ChevronDown
                className={`size-3.5 transition-transform ${importOpen ? 'rotate-180' : ''}`}
              />
            </Button>
            {dirty ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => edit(() => toDraft(base ?? null))}
                >
                  {t('Discard')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={saving}
                  onClick={() => save.mutate({ next: draft, seq: editCounts.get(teamId) ?? 0 })}
                >
                  {saving && <Loader2 className="size-4 animate-spin" />}
                  {saving ? t('Saving…') : t('Save changes')}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => inspect(inspector.section)}
              >
                <Pencil className="size-3.5" />
                {t('Edit brand')}
              </Button>
            )}
          </div>
        )}
      </header>
      {query.isPending && teamId && (
        <div aria-busy="true" className="h-40 animate-pulse rounded-xl bg-state-selected" />
      )}
      {query.isError && !query.data && (
        <LoadFailed
          message={t('Couldn’t load the brand kit.')}
          onRetry={() => void query.refetch()}
        />
      )}
      {query.data && (
        <>
          <div hidden={!importOpen}>
            <BrandKitExtractBar
              key={base?.websiteUrl ?? ''}
              initialUrl={base?.websiteUrl ?? ''}
              extracting={extract.isPending}
              extractedFrom={base?.extractedFromUrl}
              extractedAt={base?.extractedAt}
              onExtract={(url) => extract.mutate(url)}
              onQuickSetup={query.data.configured ? undefined : quickSetup.run}
              settingUp={quickSetup.running}
            />
          </div>
          {quickSetup.missionPrompt && (
            <QuickSetupBanner
              missionPrompt={quickSetup.missionPrompt}
              onOpenAgentChat={onOpenAgentChat}
            />
          )}
          <div className="flex items-start">
            <div className="min-w-0 flex-1">
              <Tabs.Panel value="board" className="outline-none">
                <div className="grid grid-cols-12 gap-4">
                  <TypeTile draft={draft} onEdit={inspect} />
                  <PaletteTile draft={draft} onEdit={inspect} />
                  <LogoTile draft={draft} onEdit={inspect} />
                  <VoiceTile draft={draft} onEdit={inspect} />
                  <ContextStrip draft={draft} onManage={() => setTab('context')} />
                </div>
              </Tabs.Panel>
              {/* Kept mounted, so the products and handles stay part of the page while hidden. */}
              <Tabs.Panel value="context" keepMounted className="outline-none">
                <BusinessContextPanel draft={draft} update={update} />
              </Tabs.Panel>
            </div>
            <BrandInspector
              open={inspector.open}
              section={inspector.section}
              draft={draft}
              update={update}
              onSection={inspect}
              onClose={() => setInspector((current) => ({ ...current, open: false }))}
            />
          </div>
        </>
      )}
    </Tabs.Root>
  )
}

/** `mine` with its blanks filled from `context`; a website URL already typed is kept too. */
function keepEdits(mine: BrandKitDraft, context: BusinessContextRecord): BrandKitDraft {
  const merged = mergeExtractedDraft(mine, context)

  return { ...merged, websiteUrl: mine.websiteUrl || merged.websiteUrl }
}

const PILL =
  'rounded-full px-3.5 py-1 text-[12.5px] font-medium text-secondary outline-none transition-colors duration-[120ms] hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus data-[active]:bg-surface-raised data-[active]:text-main data-[active]:shadow-sm'

/** The site's host for the subtitle, such as northwind.studio. */
function siteName(url: string): string | undefined {
  if (!url.trim()) return undefined
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(
      /^www\./,
      '',
    )
  } catch {
    return undefined
  }
}
