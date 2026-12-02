import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { businessContextQuery } from '../../lib/query/businessContext'
import { queryKeys } from '../../lib/query/keys'

import {
  editCounts,
  isDirty,
  mergeExtractedDraft,
  toDraft,
  toInput,
  unsavedDrafts,
} from './brandKit'
import { BrandKitAssets } from './BrandKitAssets'
import { BrandKitExtractBar } from './BrandKitExtractBar'
import { IdentityCard, VoiceRow } from './BrandKitIdentity'
import { CompetitorsList, ProductsList, SocialHandlesList } from './BrandKitLists'
import { BrandKitPalette } from './BrandKitPalette'
import { BrandKitSpecimen } from './BrandKitSpecimen'
import { LoadFailed, SectionHeader } from './shared'

import type { BrandKitDraft } from './brandKit'
import type { AtlasTeam } from '../../types'
import type { BusinessContextRecord } from '../../types/business-context'

/** The team's company profile, brand kit and voice, which every Bot on the team writes with. */
export function BrandKitSection({ team }: { team: AtlasTeam | undefined }) {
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
    <div className={dirty ? 'pb-6' : undefined}>
      <SectionHeader
        title={t('Brand Kit & Business')}
        description={t(
          'Who you are, who you sell to and how you sound. Every Bot on the team reads this before it writes a post, a reply or a page for you.',
        )}
      />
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
          <BrandKitExtractBar
            key={base?.websiteUrl ?? ''}
            initialUrl={base?.websiteUrl ?? ''}
            extracting={extract.isPending}
            extractedFrom={base?.extractedFromUrl}
            extractedAt={base?.extractedAt}
            onExtract={(url) => extract.mutate(url)}
          />
          {/* Pairs below 1100px of content and stacks below 800px, keeping the reading order. */}
          <div className="@container">
            <div className="grid gap-6 @[800px]:grid-cols-2 @[1100px]:grid-cols-12">
              <div className="@[1100px]:col-span-7 [&>section]:h-full">
                <BrandKitSpecimen draft={draft} update={update} />
              </div>
              <div className="@[1100px]:col-span-5 [&>section]:h-full">
                <BrandKitPalette draft={draft} update={update} />
              </div>
              <div className="@[1100px]:col-span-8 [&>section]:h-full">
                <BrandKitAssets draft={draft} update={update} />
              </div>
              <div className="@[1100px]:col-span-4 [&>section]:h-full">
                <IdentityCard draft={draft} update={update} />
              </div>
            </div>
            <div className="mt-6 grid gap-6 @[800px]:grid-cols-3">
              <VoiceRow draft={draft} update={update} />
            </div>
            <div className="mt-6 grid gap-6 @[800px]:grid-cols-2 @[1100px]:grid-cols-3">
              <ProductsList items={draft.products} onChange={(products) => update({ products })} />
              <SocialHandlesList
                items={draft.socialHandles}
                onChange={(socialHandles) => update({ socialHandles })}
              />
              <CompetitorsList
                items={draft.competitors}
                onChange={(competitors) => update({ competitors })}
              />
            </div>
          </div>
          {dirty && (
            <div className="sticky bottom-4 z-10 mt-6 flex items-center justify-end gap-3 rounded-xl border border-line-control bg-surface-sheet px-4 py-3 shadow-lg">
              <span className="mr-auto text-[12px] text-tertiary">{t('Unsaved changes')}</span>
              <Button
                type="button"
                variant="ghost"
                size="md"
                disabled={saving}
                onClick={() => edit(() => toDraft(base ?? null))}
              >
                {t('Discard')}
              </Button>
              <Button
                type="button"
                size="md"
                disabled={saving}
                onClick={() => save.mutate({ next: draft, seq: editCounts.get(teamId) ?? 0 })}
              >
                {saving && <Loader2 className="size-4 animate-spin" />}
                {saving ? t('Saving…') : t('Save changes')}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
