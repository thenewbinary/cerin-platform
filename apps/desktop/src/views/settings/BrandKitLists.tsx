import { Plus, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { LIMITS, newItemId } from './brandKit'
import { BrandKitCard } from './BrandKitFields'
import { inputClasses } from './styles'

import type {
  BusinessCompetitor,
  BusinessProduct,
  BusinessSocialHandle,
} from '../../types/business-context'

type ListField = { key: string; label: string; placeholder: string; required?: boolean }

type Row = { title: string; meta?: string; detail?: string }

type ItemListProps<T> = {
  title: string
  description: string
  emptyText: string
  addLabel: string
  items: T[]
  max: number
  fields: ListField[]
  describe: (item: T) => Row
  create: (values: Record<string, string>) => T
  onChange: (items: T[]) => void
}

/** A short list read at a glance, with one row to add an item and a remove button on each. */
function ItemList<T>({
  title,
  description,
  emptyText,
  addLabel,
  items,
  max,
  fields,
  describe,
  create,
  onChange,
}: ItemListProps<T>) {
  const [values, setValues] = useState<Record<string, string>>({})
  const ready = fields.every((f) => !f.required || values[f.key]?.trim())
  const full = items.length >= max
  const add = () => {
    if (!ready || full) return
    onChange([...items, create(values)])
    setValues({})
  }

  return (
    <BrandKitCard title={title} description={description}>
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line-control px-4 py-3 text-[12.5px] text-tertiary">
          {emptyText}
        </p>
      ) : (
        <ul className="divide-y divide-line-control rounded-lg border border-line-control">
          {items.map((item, index) => {
            const row = describe(item)

            return (
              <li key={index} className="flex items-start gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="flex items-baseline gap-2 text-[13px] text-main">
                    <span className="truncate font-medium">{row.title}</span>
                    {row.meta && (
                      <span className="shrink-0 text-[12px] tabular-nums text-tertiary">
                        {row.meta}
                      </span>
                    )}
                  </p>
                  {row.detail && (
                    <p className="mt-0.5 line-clamp-2 text-[12px] text-tertiary">{row.detail}</p>
                  )}
                </div>
                <IconButton
                  size="sm"
                  label={t('Remove {name}', { name: row.title })}
                  icon={<X />}
                  onClick={() => onChange(items.filter((_, i) => i !== index))}
                />
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {fields.map((field) => (
          <input
            key={field.key}
            value={values[field.key] ?? ''}
            placeholder={field.placeholder}
            aria-label={field.label}
            disabled={full}
            className={`${inputClasses} min-w-[8rem] flex-1 basis-32`}
            onChange={(event) => setValues((v) => ({ ...v, [field.key]: event.target.value }))}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              add()
            }}
          />
        ))}
        <Button type="button" size="sm" variant="secondary" disabled={!ready || full} onClick={add}>
          <Plus className="size-3.5" /> {addLabel}
        </Button>
      </div>
    </BrandKitCard>
  )
}

const optional = (value: string | undefined) => value?.trim() || undefined

const hostOf = (url: string | undefined) =>
  url?.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')

export function ProductsList({
  items,
  onChange,
}: {
  items: BusinessProduct[]
  onChange: (items: BusinessProduct[]) => void
}) {
  return (
    <ItemList
      title={t('Products')}
      description={t('What you sell, so Bots name and price it correctly.')}
      emptyText={t('No products yet.')}
      addLabel={t('Add product')}
      items={items}
      max={LIMITS.products}
      fields={[
        { key: 'name', label: t('Product name'), placeholder: t('Name'), required: true },
        { key: 'price', label: t('Price'), placeholder: t('Price') },
        { key: 'url', label: t('Product URL'), placeholder: 'https://…' },
        { key: 'summary', label: t('Product summary'), placeholder: t('One-line summary') },
      ]}
      describe={(p) => ({ title: p.name, meta: p.price, detail: p.summary ?? hostOf(p.url) })}
      create={(v) => ({
        id: newItemId(),
        name: v.name.trim(),
        price: optional(v.price),
        url: optional(v.url),
        summary: optional(v.summary),
      })}
      onChange={onChange}
    />
  )
}

export function SocialHandlesList({
  items,
  onChange,
}: {
  items: BusinessSocialHandle[]
  onChange: (items: BusinessSocialHandle[]) => void
}) {
  return (
    <ItemList
      title={t('Social handles')}
      description={t('Where your brand posts. Bots tag and link these accounts.')}
      emptyText={t('No social handles yet.')}
      addLabel={t('Add handle')}
      items={items}
      max={LIMITS.socialHandles}
      fields={[
        {
          key: 'platform',
          label: t('Platform'),
          placeholder: t('X, Instagram, LinkedIn…'),
          required: true,
        },
        { key: 'handle', label: t('Handle'), placeholder: '@yourbrand', required: true },
        { key: 'url', label: t('Profile URL'), placeholder: 'https://…' },
      ]}
      describe={(h) => ({ title: h.handle, meta: h.platform, detail: hostOf(h.url) })}
      create={(v) => ({
        platform: v.platform.trim(),
        handle: v.handle.trim(),
        url: optional(v.url),
      })}
      onChange={onChange}
    />
  )
}

export function CompetitorsList({
  items,
  onChange,
}: {
  items: BusinessCompetitor[]
  onChange: (items: BusinessCompetitor[]) => void
}) {
  return (
    <ItemList
      title={t('Competitors')}
      description={t('Who you are compared with, so Bots can position against them.')}
      emptyText={t('No competitors yet.')}
      addLabel={t('Add competitor')}
      items={items}
      max={LIMITS.competitors}
      fields={[
        { key: 'name', label: t('Competitor name'), placeholder: t('Name'), required: true },
        { key: 'url', label: t('Competitor URL'), placeholder: 'https://…' },
        { key: 'notes', label: t('Notes'), placeholder: t('How you differ') },
      ]}
      describe={(c) => ({ title: c.name, meta: c.handle, detail: c.notes ?? hostOf(c.url) })}
      create={(v) => ({ name: v.name.trim(), url: optional(v.url), notes: optional(v.notes) })}
      onChange={onChange}
    />
  )
}
