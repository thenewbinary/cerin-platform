// One Connectors catalog: Cerin's own categories and the business catalog's groups merged into a
// single ordered list of sections, so a service reads by what it does, never by where it comes
// from. No JSX, so `node --test` loads it directly.

import type { ConnectorCategoryId } from '../../lib/connectorCategories.ts'
import type { BusinessGroupId } from '../../types/business-connectors.ts'

/** A business group that covers the same ground as a Cerin category shares its section. */
const GROUP_HOME: Partial<Record<BusinessGroupId, ConnectorCategoryId>> = {
  productivity: 'project-management',
  files: 'document',
}

type SectionKey = ConnectorCategoryId | BusinessGroupId

// Everyday tools first, then the business groups, then engineering; Other closes the list.
const SECTION_ORDER: readonly SectionKey[] = [
  'messaging',
  'project-management',
  'document',
  'design',
  'crm',
  'social',
  'support',
  'finance',
  'accounting',
  'commerce',
  'source-control',
  'infrastructure',
  'observability',
  'databases',
  'networking',
  'compliance',
  'other',
]

export type CatalogSectionPlan<N> = {
  key: SectionKey
  /** Cerin's own category here, if any is shown; its title names a shared section. */
  native: N | null
  /** The business group whose services join this section, if any. */
  group: BusinessGroupId | null
}

/** The section a business group lands in: a shared Cerin category, or its own. */
export function sectionKeyOfGroup(group: BusinessGroupId): SectionKey {
  return GROUP_HOME[group] ?? group
}

const rank = (key: SectionKey) => {
  const index = SECTION_ORDER.indexOf(key)

  return index === -1 ? SECTION_ORDER.length : index
}

/**
 * Every section to show, in catalog order: each shown Cerin category and each business group with
 * something to list, a group whose ground a category covers merged into that category's section.
 */
export function mergeCatalogSections<N extends { id: ConnectorCategoryId }>(
  native: readonly N[],
  groups: readonly BusinessGroupId[],
): CatalogSectionPlan<N>[] {
  const sections = new Map<SectionKey, CatalogSectionPlan<N>>()

  for (const category of native) {
    sections.set(category.id, { key: category.id, native: category, group: null })
  }
  for (const group of groups) {
    const key = sectionKeyOfGroup(group)
    const known = sections.get(key)

    sections.set(key, { key, native: known?.native ?? null, group })
  }

  return [...sections.values()].sort((a, b) => rank(a.key) - rank(b.key))
}

/** Entries filed by business group, each group keeping their order. */
export function entriesByGroup<E>(
  entries: readonly E[],
  groupOf: (entry: E) => BusinessGroupId,
): Map<BusinessGroupId, E[]> {
  const out = new Map<BusinessGroupId, E[]>()

  for (const entry of entries) {
    const group = groupOf(entry)

    out.set(group, [...(out.get(group) ?? []), entry])
  }

  return out
}
