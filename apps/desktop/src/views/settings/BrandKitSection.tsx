import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { businessContextQuery } from '../../lib/query/businessContext'
import { queryKeys } from '../../lib/query/keys'

import { isDirty, LIMITS, toDraft, toInput } from './brandKit'
import { BrandKitExtractBar } from './BrandKitExtractBar'
import { BrandKitCard, ChipListField } from './BrandKitFields'
import { CompetitorsList, ProductsList, SocialHandlesList } from './BrandKitLists'
import { BrandKitVisuals } from './BrandKitVisuals'
import { Field, LoadFailed, SectionHeader } from './shared'
import { inputClasses } from './styles'

import type { BrandKitDraft } from './brandKit'
import type { AtlasTeam } from '../../types'
import type { BusinessContextRecord, BusinessContextResponse } from '../../types/business-context'

/** The team's company profile, brand kit and voice, which every Bot on the team writes with. */
export function BrandKitSection({ team }: { team: AtlasTeam | undefined }) {
  const teamId = team?.id ?? ''
  const query = useQuery({ ...businessContextQuery(teamId), enabled: Boolean(teamId) })
  const queryClient = useQueryClient()
  const record = query.data?.context ?? null
  // The record the draft was last loaded from; a refetch only replaces an untouched draft.
  const [base, setBase] = useState<BusinessContextRecord | null | undefined>(undefined)
  const [draft, setDraft] = useState<BrandKitDraft>(() => toDraft(null))
  const dirty = base !== undefined && isDirty(draft, base)

  if (query.data && record !== base && !dirty) {
    setBase(record)
    setDraft(toDraft(record))
  }

  const adopt = (response: BusinessContextResponse) => {
    queryClient.setQueryData(queryKeys.businessContext(teamId), response)
    setBase(response.context)
    setDraft(toDraft(response.context))
  }

  const save = useMutation({
    mutationFn: (next: BrandKitDraft) =>
      api.atlasSaveBusinessContext(teamId, toInput(next, base ?? null)),
    onSuccess: (response) => {
      adopt(response)
      toast.success(t('Brand kit saved'))
    },
    onError: (err) => toast.apiError(t('Couldn’t save the brand kit'), err),
  })

  const extract = useMutation({
    mutationFn: (url: string) => api.atlasExtractBusinessContext(teamId, url, true),
    onSuccess: (result) => {
      if (result.context) adopt({ configured: true, context: result.context })
      else setDraft((current) => ({ ...current, ...toDraft(result.draft) }))
      toast.success(t('Filled in from the website'), t('Review the details, then save.'))
    },
    onError: (err) => toast.apiError(t('Couldn’t read that website'), err),
  })

  const update = (patch: Partial<BrandKitDraft>) =>
    setDraft((current) => ({ ...current, ...patch }))

  return (
    <div className="pb-20">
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
          <div className="space-y-5">
            <OverviewCard draft={draft} update={update} />
            <BrandKitVisuals draft={draft} update={update} />
            <VoiceCard draft={draft} update={update} />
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
          <div className="sticky bottom-0 mt-6 flex items-center justify-end gap-3 border-t border-line-control bg-surface-sheet py-3">
            {dirty && <span className="text-[12px] text-tertiary">{t('Unsaved changes')}</span>}
            <Button
              type="button"
              variant="ghost"
              size="md"
              disabled={!dirty || save.isPending}
              onClick={() => setDraft(toDraft(base ?? null))}
            >
              {t('Discard')}
            </Button>
            <Button
              type="button"
              size="md"
              disabled={!dirty || save.isPending}
              onClick={() => save.mutate(draft)}
            >
              {save.isPending && <Loader2 className="size-4 animate-spin" />}
              {save.isPending ? t('Saving…') : t('Save changes')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

type CardProps = { draft: BrandKitDraft; update: (patch: Partial<BrandKitDraft>) => void }

function OverviewCard({ draft, update }: CardProps) {
  return (
    <BrandKitCard title={t('Overview')}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Company name')}>
          <input
            value={draft.companyName}
            maxLength={LIMITS.companyName}
            placeholder={t('Acme Inc.')}
            className={inputClasses}
            onChange={(event) => update({ companyName: event.target.value })}
          />
        </Field>
        <Field label={t('Tagline')}>
          <input
            value={draft.tagline}
            maxLength={LIMITS.tagline}
            placeholder={t('The one line you lead with')}
            className={inputClasses}
            onChange={(event) => update({ tagline: event.target.value })}
          />
        </Field>
      </div>
      <Field label={t('Overview')} hint={t('What the company does, in a few sentences.')}>
        <textarea
          rows={4}
          value={draft.overview}
          maxLength={LIMITS.overview}
          className={`${inputClasses} h-auto py-2 leading-relaxed`}
          onChange={(event) => update({ overview: event.target.value })}
        />
      </Field>
      <Field label={t('Target audience')} hint={t('Who you sell to, and what they care about.')}>
        <input
          value={draft.audience}
          maxLength={LIMITS.audience}
          placeholder={t('Heads of growth at Series A SaaS companies')}
          className={inputClasses}
          onChange={(event) => update({ audience: event.target.value })}
        />
      </Field>
    </BrandKitCard>
  )
}

function VoiceCard({ draft, update }: CardProps) {
  return (
    <BrandKitCard
      title={t('Voice')}
      description={t('How Bots sound when they write as you, and the words they never use.')}
    >
      <ChipListField
        label={t('Tone of voice')}
        placeholder={t('Confident, warm, plain-spoken…')}
        values={draft.toneOfVoice}
        max={LIMITS.toneOfVoice}
        onChange={(toneOfVoice) => update({ toneOfVoice })}
      />
      <ChipListField
        label={t('Preferred phrasing')}
        placeholder={t('Phrases you like to use')}
        values={draft.doSay}
        max={LIMITS.phrasing}
        tone="positive"
        onChange={(doSay) => update({ doSay })}
      />
      <ChipListField
        label={t('Never say')}
        hint={t('Bots leave these out of everything they write for you.')}
        placeholder={t('Game-changer, synergy, delve…')}
        values={draft.neverSay}
        max={LIMITS.phrasing}
        tone="negative"
        onChange={(neverSay) => update({ neverSay })}
      />
    </BrandKitCard>
  )
}
