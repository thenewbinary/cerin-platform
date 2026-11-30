import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createLibrary, createStreamingParser, defineComponent } from '@openuidev/lang-core'

import { OPENUI_ROOT, VISUAL_COMPONENTS } from './openuiCatalog.ts'
import { openUIReadTheSame } from './openuiCrossCheck.ts'
import { gateVisual } from './openuiGate.ts'
import {
  VISUAL_EXAMPLES,
  VISUAL_PROMPT_OPTIONS,
  defineVisualComponents,
  normalizeProps,
} from './openuiSchema.ts'

// The same library the renderer builds, without React renderers.
const library = createLibrary({
  components: defineVisualComponents(defineComponent as never, () => null),
  root: OPENUI_ROOT,
})
const schema = library.toJSONSchema()
const openUI = (body: string) => createStreamingParser(schema, OPENUI_ROOT).set(body, true)

// Synthetic programs covering every component, references, nulls and layout.
const CORPUS = [
  ...VISUAL_EXAMPLES,
  [
    'root = Visual("T", "S", [row, area, bars, list, table], "As read")',
    'row = StatRow([one, Stat("b"), Stat("c", -2.5, "%", "note"), Stat("d", null, null, "x")])',
    'one = Stat("a", 0)',
    'area = AreaChart("A", labels, [s1, s2], "ms", true)',
    'labels = ["l1", "l2"]',
    's1 = Series("one", [1, null])',
    's2 = Series("two", [2e3, -4])',
    'bars = BarChart("B", ["x"], [Series("s", [3])])',
    'list = StatusList("L", [StatusItem("a", "Running", "ok"), StatusItem("b", "Off", "critical", "since 9:00")])',
    'table = Table("Tb", ["k", "v"], [])',
  ].join('\n'),
  'root = Visual("T", "S", [\n  StatRow([\n    Stat("a", 1)\n  ])\n])',
]

test('OpenUI reads every admitted program exactly as the host gate does', () => {
  for (const body of CORPUS) {
    const admitted = gateVisual(body)

    assert.ok(admitted.ok, `${body}\n${JSON.stringify(admitted)}`)
    assert.ok(openUIReadTheSame(openUI(body), admitted), body)
  }
})

test('the cross-check refuses a parse that differs from the admitted program', () => {
  const body = VISUAL_EXAMPLES[1]
  const admitted = gateVisual(body)

  assert.ok(admitted.ok)
  const tampered = structuredClone(admitted)

  tampered.tree.props.title = 'Different'
  assert.equal(openUIReadTheSame(openUI(body), tampered), false, 'different value')
  assert.equal(openUIReadTheSame(openUI(body), { ...admitted, statements: 2 }), false, 'count')
  // OpenUI on its own would run this program's Query and keep its $state; the check refuses both.
  const withQuery = `${body}\nq = Query("tool", {}, [])\n$n = 1`

  assert.equal(openUIReadTheSame(openUI(withQuery), admitted), false, 'Query and $state')
  assert.equal(openUIReadTheSame(openUI(`${body}\nx = 1`), admitted), false, 'orphan')
  const extraArg = body.replace('"ok")', '"ok", "detail", "extra")')

  assert.equal(openUIReadTheSame(openUI(extraArg), admitted), false, 'excess argument')
})

test("Zod key order is the catalog's argument order, so positions map to the same names", () => {
  for (const component of VISUAL_COMPONENTS) {
    const props = schema.$defs?.[component.name]?.properties ?? {}

    assert.deepEqual(
      Object.keys(props),
      component.params.map((param) => param.name),
      component.name,
    )
  }
})

test('the generated prompt offers only the static catalog', () => {
  const prompt = library.prompt(VISUAL_PROMPT_OPTIONS)

  for (const component of VISUAL_COMPONENTS) assert.ok(prompt.includes(`${component.name}(`))
  for (const absent of ['Query(', 'Mutation(', '@Count', '@Each', '@Run', '@OpenUrl', '$'])
    assert.ok(!prompt.includes(absent), absent)
  assert.ok(prompt.includes('```openui-lang'))
})

test('renderer props keep only declared keys, so nothing undeclared reaches the DOM', () => {
  const props = normalizeProps('Stat', {
    label: 'Latency',
    value: 12,
    onClick: 'alert(1)',
    style: { color: 'red' },
    className: 'fixed inset-0',
    href: ['javascript', 'alert(1)'].join(':'),
    dangerouslySetInnerHTML: { __html: '<img src=x onerror=alert(1)>' },
  })

  assert.deepEqual(props, { label: 'Latency', value: 12 })
})

test('renderer props enforce finite numbers, lengths, counts and allowed children', () => {
  const bad: [string, unknown][] = [
    ['Stat', { label: 'a', value: Number.POSITIVE_INFINITY }],
    ['Stat', { label: 'a', value: Number.NaN }],
    ['Stat', { label: 'a', value: 1e16 }],
    ['Stat', { label: 'a'.repeat(81) }],
    ['Series', { name: 's', values: [] }],
    ['Series', { name: 's', values: Array(367).fill(1) }],
    ['Series', { name: 's', values: ['1'] }],
    ['StatusItem', { label: 'a', state: 'b', tone: 'green' }],
    ['Table', { title: 't', columns: ['a'], rows: [[{ toString: 'x' }]] }],
    ['Table', { title: 't', columns: Array(13).fill('c'), rows: [] }],
    [
      'Visual',
      {
        title: 't',
        source: 's',
        children: [{ type: 'element', typeName: 'Button', props: {} }],
      },
    ],
    ['Visual', { title: 't', children: [] }],
    ['Unknown', {}],
  ]

  for (const [name, props] of bad) assert.equal(normalizeProps(name, props), null, name)
  // An optional argument written as null is the same as one left out.
  assert.deepEqual(normalizeProps('Stat', { label: 'a', value: null, unit: null }), {
    label: 'a',
    value: undefined,
    unit: undefined,
  })
  assert.deepEqual(normalizeProps('Series', { name: 's', values: [null, -1.5] }), {
    name: 's',
    values: [null, -1.5],
  })
})
