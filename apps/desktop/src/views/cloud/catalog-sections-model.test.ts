import assert from 'node:assert/strict'
import test from 'node:test'

import {
  entriesByGroup,
  mergeCatalogSections,
  sectionKeyOfGroup,
} from './catalog-sections-model.ts'

import type { ConnectorCategoryId } from '../../lib/connectorCategories.ts'
import type { BusinessGroupId } from '../../types/business-connectors.ts'

const native = (...ids: ConnectorCategoryId[]) => ids.map((id) => ({ id, title: id }))

test('a business group covering a Cerin category shares its section', () => {
  assert.equal(sectionKeyOfGroup('productivity'), 'project-management')
  assert.equal(sectionKeyOfGroup('files'), 'document')
  assert.equal(sectionKeyOfGroup('finance'), 'finance')
  assert.equal(sectionKeyOfGroup('other'), 'other')
})

test('merged sections keep both sources under one key, in catalog order', () => {
  const categories = native('messaging', 'project-management', 'document', 'source-control')
  const sections = mergeCatalogSections(categories, ['files', 'productivity', 'finance', 'other'])

  assert.deepEqual(
    sections.map(({ key, native: own, group }) => [key, own?.id ?? null, group]),
    [
      ['messaging', 'messaging', null],
      ['project-management', 'project-management', 'productivity'],
      ['document', 'document', 'files'],
      ['finance', null, 'finance'],
      ['source-control', 'source-control', null],
      ['other', null, 'other'],
    ],
  )
})

test('a group whose Cerin category is filtered out still gets its section', () => {
  const sections = mergeCatalogSections(native('messaging'), ['productivity'])

  assert.deepEqual(
    sections.map(({ key, native: own, group }) => [key, own?.id ?? null, group]),
    [
      ['messaging', 'messaging', null],
      ['project-management', null, 'productivity'],
    ],
  )
})

test('with no business groups the Cerin categories keep their order', () => {
  const ids: ConnectorCategoryId[] = [
    'messaging',
    'project-management',
    'document',
    'design',
    'source-control',
    'infrastructure',
    'observability',
    'databases',
    'networking',
    'compliance',
  ]

  assert.deepEqual(
    mergeCatalogSections(native(...ids), []).map((section) => section.key),
    ids,
  )
  assert.deepEqual(mergeCatalogSections([], []), [])
})

test('every business group lands in exactly one section', () => {
  const groups: BusinessGroupId[] = [
    'social',
    'finance',
    'accounting',
    'crm',
    'files',
    'productivity',
    'commerce',
    'support',
    'other',
  ]
  const sections = mergeCatalogSections([], groups)

  assert.equal(sections.length, groups.length)
  assert.deepEqual(new Set(sections.map((section) => section.group)), new Set(groups))
})

test('entries file by group, each keeping its own order', () => {
  const entries = [
    { name: 'a', group: 'finance' as const },
    { name: 'b', group: 'files' as const },
    { name: 'c', group: 'finance' as const },
  ]
  const byGroup = entriesByGroup(entries, (entry) => entry.group)

  assert.deepEqual([...byGroup.keys()], ['finance', 'files'])
  assert.deepEqual(
    byGroup.get('finance')?.map((entry) => entry.name),
    ['a', 'c'],
  )
})
