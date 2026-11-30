import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { createLibrary, createStreamingParser, defineComponent } from '@openuidev/lang-core'

import {
  OPENUI_FENCE_LANGUAGE,
  OPENUI_ROOT,
  VISUAL_COMPONENTS,
  VISUAL_LIMITS,
} from './openuiCatalog.ts'
import { openUIReadTheSame } from './openuiCrossCheck.ts'
import { gateVisual } from './openuiGate.ts'
import { defineVisualComponents } from './openuiSchema.ts'
import { scanVisualFences } from './visualFences.ts'

import type { Param } from './openuiCatalog.ts'

// The cerin-visuals skill bots read, checked against the catalog this client enforces.
const SKILL = readFileSync(
  new URL(
    '../../../../../backend/src/lib/agent/builtin-skills/skills/cerin-visuals/SKILL.md',
    import.meta.url,
  ),
  'utf8',
)
const library = createLibrary({
  components: defineVisualComponents(defineComponent as never, () => null),
  root: OPENUI_ROOT,
})
const openUI = (body: string) =>
  createStreamingParser(library.toJSONSchema(), OPENUI_ROOT).set(body, true)

const fenced = (tag: string) =>
  [...SKILL.matchAll(/^```([^\n]*)\n([\s\S]*?)^```$/gm)]
    .filter((m) => m[1] === tag)
    .map((m) => m[2].replace(/\n$/, ''))

test('both skill examples pass the host gate and OpenUI reads them identically', () => {
  const examples = fenced(OPENUI_FENCE_LANGUAGE)

  assert.equal(examples.length, 2)
  for (const body of examples) {
    const admitted = gateVisual(body)

    assert.ok(admitted.ok, `${body}\n${JSON.stringify(admitted)}`)
    assert.ok(openUIReadTheSame(openUI(body), admitted), body)
  }
  // Only the exact tag is intercepted; the skill's own examples are found as visuals.
  assert.deepEqual(
    scanVisualFences(`\`\`\`${OPENUI_FENCE_LANGUAGE}\n${examples[0]}\n\`\`\``).length,
    1,
  )
  assert.ok(SKILL.includes(`followed by \`${OPENUI_FENCE_LANGUAGE}\` and nothing`))
})

const typeOf = (param: Param): string => {
  const spec = param.spec

  switch (spec.kind) {
    case 'string':
      return 'string'
    case 'number':
      return param.nullable ? 'number | null' : 'number'
    case 'boolean':
      return 'boolean'
    case 'enum':
      return spec.values.map((v) => `"${v}"`).join(' | ')
    case 'strings':
      return 'string[]'
    case 'numbers':
      return '(number | null)[]'
    case 'cells':
      return '(string | number | null)[][]'
    case 'children':
      return spec.of.length > 1 ? `(${spec.of.join(' | ')})[]` : `${spec.of[0]}[]`
  }
}

test('every signature in the skill is the catalog signature: names, order, optionality, types', () => {
  const block = fenced('text')[0] ?? ''
  const written = new Map(
    [...block.matchAll(/^(\w+)\((.*)\)$/gm)].map((m) => [m[1], m[2]] as const),
  )

  assert.deepEqual([...written.keys()].sort(), VISUAL_COMPONENTS.map((c) => c.name).sort())
  for (const component of VISUAL_COMPONENTS) {
    const expected = component.params
      .map((p) => `${p.name}${p.required ? '' : '?'}: ${typeOf(p)}`)
      .join(', ')

    assert.equal(written.get(component.name), expected, component.name)
  }
})

test('the limits table states the limits the gate and renderer enforce', () => {
  const param = (component: string, name: string) =>
    VISUAL_COMPONENTS.find((c) => c.name === component)!.params.find((p) => p.name === name)!.spec
  const max = (component: string, name: string) => {
    const spec = param(component, name)

    return spec.kind === 'string' ? spec.max : Number.NaN
  }
  const range = (component: string, name: string) => {
    const spec = param(component, name)

    return 'min' in spec && 'max' in spec ? `${String(spec.min)} to ${String(spec.max)}` : ''
  }
  const row = (label: string) =>
    SKILL.split('\n').find((line) => line.startsWith(`| ${label} |`)) ?? ''
  const rows = param('Table', 'rows')
  const columns = param('Table', 'columns')
  const labels = param('LineChart', 'labels')

  assert.match(
    row('Fence body'),
    new RegExp(
      `${String(VISUAL_LIMITS.bytes / 1024)} KiB \\(UTF-8\\), ${String(VISUAL_LIMITS.lines)} lines, ${String(VISUAL_LIMITS.statements)} statements`,
    ),
  )
  assert.match(
    row('Nesting of calls and lists, counted from `root`'),
    new RegExp(`${String(VISUAL_LIMITS.depth)} levels`),
  )
  assert.match(row('Values after expanding references'), new RegExp(String(VISUAL_LIMITS.nodes)))
  assert.match(row('Blocks in one `Visual`'), new RegExp(range('Visual', 'children')))
  assert.match(row('Stats in a `StatRow`'), new RegExp(range('StatRow', 'stats')))
  for (const chart of ['LineChart', 'AreaChart', 'BarChart'])
    assert.match(row('Series per chart'), new RegExp(range(chart, 'series')))
  assert.match(
    row('Labels per chart (values per series)'),
    new RegExp(range('LineChart', 'labels')),
  )
  assert.match(row('Labels per chart (values per series)'), new RegExp(range('Series', 'values')))
  assert.ok(rows.kind === 'cells' && columns.kind === 'strings' && labels.kind === 'strings')
  assert.match(
    row('`Table` columns / rows'),
    new RegExp(`${range('Table', 'columns')} / up to ${String(rows.maxRows)}`),
  )
  assert.equal(rows.maxCells, columns.max, 'a row never holds more cells than there are columns')
  assert.match(row('`StatusList` items'), new RegExp(range('StatusList', 'items')))
  assert.ok(SKILL.includes(`at most 1e${String(Math.log10(VISUAL_LIMITS.magnitude))} in size`))

  const lengths = row('Text length in characters')
  const expected: [string, number][] = [
    ['`Visual` title', max('Visual', 'title')],
    ['source', max('Visual', 'source')],
    ['asOf', max('Visual', 'asOf')],
    ['chart, table and list titles', max('LineChart', 'title')],
    ['chart label', labels.maxLength],
    ['series name', max('Series', 'name')],
    ['unit', max('LineChart', 'unit')],
    ['stat label', max('Stat', 'label')],
    ['detail', max('Stat', 'detail')],
    ['column', columns.maxLength],
    ['cell', rows.maxLength],
    ['status label', max('StatusItem', 'label')],
    ['state', max('StatusItem', 'state')],
  ]

  for (const [label, value] of expected)
    assert.ok(lengths.includes(`${label} ${String(value)}`), `${label} ${String(value)}`)
  for (const name of ['AreaChart', 'BarChart', 'Table', 'StatusList'])
    assert.equal(max(name, 'title'), max('LineChart', 'title'), `${name} title`)
  assert.equal(max('StatusItem', 'detail'), max('Stat', 'detail'))
})

test('required source and null semantics in the skill match what the gate enforces', () => {
  const noSource = 'root = Visual("T")'
  const nullStat = 'root = Visual("T", "S", [StatRow([Stat("a", null)])])'
  const nullGap = 'root = Visual("T", "S", [LineChart("C", ["a", "b"], [Series("s", [1, null])])])'

  assert.equal(gateVisual(noSource).ok, false, 'a visual without a source is refused')
  assert.ok(SKILL.includes('A visual without a source is\n  refused.'))
  assert.ok(gateVisual(nullStat).ok, 'null is an unknown Stat value')
  assert.ok(gateVisual(nullGap).ok, 'null is a gap in a series')
  assert.equal(
    gateVisual('root = Visual("T", "S", [LineChart("C", ["a", "b"], [Series("s", [1])])])').ok,
    false,
    'one value per label',
  )
  assert.equal(
    gateVisual('root = Visual("T", "S", [Table("T", ["a", "b"], [["x"]])])').ok,
    false,
    'one cell per column',
  )
})
