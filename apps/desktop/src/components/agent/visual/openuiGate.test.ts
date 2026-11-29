import assert from 'node:assert/strict'
import { test } from 'node:test'

import { VISUAL_LIMITS } from './openuiCatalog.ts'
import { boundedSource, gatePartialVisual, gateVisual } from './openuiGate.ts'
import { VISUAL_EXAMPLES } from './openuiSchema.ts'

// Synthetic programs only. Each failing case names why it must fail.
const TABLE = 't = Table("Title", ["A", "B"], [["x", 1], ["y", null]])'
const program = (...rest: string[]) => ['root = Visual("Title", "Source", [t])', ...rest].join('\n')
const valid = program(TABLE)

const reason = (body: string) => {
  const result = gateVisual(body)

  return result.ok ? 'ok' : result.reason
}

test('the catalog examples are admitted and expand to the full tree', () => {
  for (const example of VISUAL_EXAMPLES) assert.equal(reason(example), 'ok', example)
  const result = gateVisual(valid)

  assert.ok(result.ok)
  assert.equal(result.statements, 2)
  assert.deepEqual(result.tree, {
    type: 'element',
    typeName: 'Visual',
    props: {
      title: 'Title',
      source: 'Source',
      children: [
        {
          type: 'element',
          typeName: 'Table',
          props: {
            title: 'Title',
            columns: ['A', 'B'],
            rows: [
              ['x', 1],
              ['y', null],
            ],
          },
        },
      ],
    },
  })
})

test('values may span lines, use negatives, decimals, exponents, unicode and escapes', () => {
  const body = [
    'root = Visual("Café \\"Δ\\" \\u00e9", "Source 来源", [c], "09:00")',
    'c = LineChart("t", [',
    '  "a",',
    '  "b"',
    '], [Series("s", [-1.5, 2e3])], null)',
  ].join('\n')
  const result = gateVisual(body)

  assert.ok(result.ok, JSON.stringify(result))
  assert.equal(result.tree.props.title, 'Café "Δ" é')
})

test('every OpenUI feature outside the static catalog is refused as unsupported', () => {
  const cases: Record<string, string> = {
    query: program(TABLE, 'q = Query("tool", {}, [])'),
    queryInline: 'root = Visual("T", "S", [Query("tool")])',
    mutation: program(TABLE, 'm = Mutation("delete_all", {})'),
    state: program('t = Table("T", ["A"], [[$count]])', '$count = 1'),
    builtinCount: program('t = Table("T", ["A"], [[@Count([1, 2])]])'),
    builtinEach: program('t = StatRow(@Each([1], "x", Stat("a", 1)))'),
    run: program(TABLE, 'a = @Run(q)'),
    openUrl: program(TABLE, 'a = @OpenUrl("https://example.com")'),
    toAssistant: program(TABLE, 'a = @ToAssistant("hi")'),
    object: program('t = Table("T", ["A"], [[{ a: 1 }]])'),
    namedArg: program('t = Table(title: "T", ["A"], [])'),
    hashComment: program(TABLE, '# note'),
    slashComment: program(TABLE, '// note'),
    singleQuote: program("t = Table('T', ['A'], [])"),
    backtick: program('t = Table(`T`, ["A"], [])'),
    plus: program('t = Table("T" + "U", ["A"], [])'),
    equality: program('t = Table("T", ["A"], [[1 == 1]])'),
    ternary: program('t = Table(true ? "T" : "U", ["A"], [])'),
    member: program('t = Table(x.y, ["A"], [])', 'x = 1'),
    button: program('t = Button("Click")'),
    form: program('t = Form("f", [])'),
    image: program('t = Image("https://example.com/a.png")'),
    link: program('t = Link("https://example.com")'),
    marker: program(TABLE).replace('"Title"', '"]]>openui:content"'),
    nanWord: program('t = StatRow([Stat("a", NaN)])'),
    infinityWord: program('t = StatRow([Stat("a", Infinity)])'),
  }

  for (const [name, body] of Object.entries(cases)) assert.equal(reason(body), 'unsupported', name)
})

test('programs that break the structure rules are refused as invalid', () => {
  const cases: Record<string, string> = {
    empty: '',
    rootNotFirst: `${TABLE}\nroot = Visual("T", "S", [t])`,
    rootNotVisual: 'root = Table("T", ["A"], [])',
    rootByReference: 'root = v\nv = Visual("T", "S", [])',
    noRoot: TABLE,
    duplicate: program(TABLE, TABLE),
    orphan: program(TABLE, 'x = Stat("unused", 1)'),
    unresolved: 'root = Visual("T", "S", [missing])',
    cycle: 'root = Visual("T", "S", [a])\na = StatRow(b)\nb = [a]',
    selfCycle: 'root = Visual("T", "S", [a])\na = StatRow([a])',
    rootReference: 'root = Visual("T", "S", [root])',
    trailingComma: 'root = Visual("T", "S", [t],)\nt = Table("T", ["A"], [])',
    lowercaseCall: program('t = table("T")'),
    missingRequired: 'root = Visual("T", "S")',
    excessArgs: program('t = Table("T", ["A"], [], "extra")'),
    nullRequired: 'root = Visual("T", null, [])',
    wrongType: 'root = Visual(1, "S", [])',
    wrongChild: 'root = Visual("T", "S", [Stat("a", 1)])',
    stringValue: program('t = StatRow([Stat("a", "12")])'),
    badTone: program('t = StatusList("T", [StatusItem("a", "b", "green")])'),
    seriesLength: program('t = LineChart("T", ["a", "b"], [Series("s", [1])])'),
    rowLength: program('t = Table("T", ["A", "B"], [["only one"]])'),
    emptyChildren: 'root = Visual("T", "S", [])',
    infinity: program('t = StatRow([Stat("a", 1e999)])'),
    overMagnitude: program('t = StatRow([Stat("a", 1e16)])'),
    malformedNumber: program('t = StatRow([Stat("a", 1.2.3)])'),
    rawNewlineInString: 'root = Visual("T\nU", "S", [t])\nt = Table("T", ["A"], [])',
    bidi: program(TABLE).replace('"Source"', '"Source ‮evil"'),
    unterminated: 'root = Visual("T',
    nonAscii: program(TABLE, '× = 1'),
  }

  for (const [name, body] of Object.entries(cases)) assert.equal(reason(body), 'invalid', name)
})

test('size, count, depth and expansion limits refuse a visual as too large', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => `["r${String(i)}"]`).join(', ')
  const nested = (depth: number) => {
    // StatRow([Stat]) inside Visual is depth 3; arrays of arrays push past the limit through cells.
    let cell = '"x"'

    for (let i = 0; i < depth; i++) cell = `[${cell}]`

    return program(`t = Table("T", ["A"], [${cell}])`)
  }
  const fanOut = [
    'root = Visual("T", "S", [t, t, t, t, t, t])',
    `t = Table("T", [${Array(12).fill('"c"').join(',')}], [${Array(50).fill('r').join(',')}])`,
    `r = [${Array(12).fill('c').join(',')}]`,
    'c = "x"',
  ].join('\n')
  const cases: Record<string, string> = {
    bytes: program(TABLE, `x = "${'a'.repeat(VISUAL_LIMITS.bytes)}"`),
    // Under the limit in UTF-16 units, over it in UTF-8 bytes.
    multibyteBytes: program(`t = Table("${'€'.repeat(6000)}", ["A"], [])`),
    lines: program(TABLE) + '\n'.repeat(VISUAL_LIMITS.lines),
    statements: [
      'root = Visual("T", "S", [s0])',
      ...Array.from({ length: VISUAL_LIMITS.statements }, (_, i) => {
        const next =
          i + 1 < VISUAL_LIMITS.statements ? `s${String(i + 1)}` : 'StatRow([Stat("a", 1)])'

        return `s${String(i)} = ${next}`
      }),
    ].join('\n'),
    depth: nested(VISUAL_LIMITS.depth),
    expansion: fanOut,
    rows: program(`t = Table("T", ["A"], [${rows(51)}])`),
    columns: program(`t = Table("T", [${Array(13).fill('"c"').join(', ')}], [])`),
    series: program(`t = BarChart("T", ["a"], [${Array(7).fill('Series("s", [1])').join(', ')}])`),
    labels: program(
      `t = BarChart("T", [${Array(367).fill('"l"').join(',')}], [Series("s", [${Array(367).fill('1').join(',')}])])`,
    ),
    children: `root = Visual("T", "S", [${Array(7).fill('t').join(', ')}])\n${TABLE}`,
    title: program(TABLE).replace('"Title", "Source"', `"${'x'.repeat(121)}", "Source"`),
    stats: program(`t = StatRow([${Array(5).fill('Stat("a", 1)').join(', ')}])`),
  }

  for (const [name, body] of Object.entries(cases)) assert.equal(reason(body), 'tooLarge', name)
  // The fan-out program is small to write but expands past the node budget.
  assert.ok(fanOut.length < 500)
  // Bytes, not characters: 6000 euro signs are 18000 bytes.
  assert.deepEqual(gatePartialVisual(`root = Visual("${'€'.repeat(6000)}`), {
    ok: false,
    reason: 'tooLarge',
  })
})

test('hostile strings are admitted as plain data, to be rendered as text', () => {
  const body = program(
    't = Table("<img src=x onerror=alert(1)>", ["javascript:alert(1)"], [["<script>x</script>"]])',
  )
  const result = gateVisual(body)

  assert.ok(result.ok)
  assert.equal(
    (result.tree.props.children as { props: { title: string } }[])[0].props.title,
    '<img src=x onerror=alert(1)>',
  )
})

test('a streaming body is pending until something rules it out for good', () => {
  for (const prefix of [
    '',
    'ro',
    'root = Vis',
    'root = Visual("Ti',
    'root = Visual("Title", "Source", [t])\nt = Table("T", ["A"], [[1e',
    'root = Visual("Title", "Source", [t])\nt = Table("T", ["A"], [[-',
    'root = Visual("Title", "Source", [t])\nt = Sta',
  ])
    assert.deepEqual(gatePartialVisual(prefix), { ok: true }, prefix)
  assert.deepEqual(gatePartialVisual('root = Visual("T", "S", [q])\nq = Query("'), {
    ok: false,
    reason: 'unsupported',
  })
  assert.deepEqual(gatePartialVisual('root = Visual("T", "S", [@Count'), {
    ok: false,
    reason: 'unsupported',
  })
  assert.deepEqual(gatePartialVisual('title = Visual("T"'), { ok: false, reason: 'invalid' })
  assert.deepEqual(gatePartialVisual('x'.repeat(VISUAL_LIMITS.bytes + 1)), {
    ok: false,
    reason: 'tooLarge',
  })
})

test('the source shown under a fallback is bounded and never splits a character', () => {
  const long = Array.from({ length: 100 }, (_, i) => `line ${String(i)}`).join('\n')
  const lines = boundedSource(long)

  assert.equal(lines.text.split('\n').length, VISUAL_LIMITS.fallbackSourceLines)
  assert.ok(lines.truncated)
  const emoji = boundedSource(`${'a'.repeat(VISUAL_LIMITS.fallbackSourceChars - 1)}😀tail`)

  assert.ok(emoji.truncated)
  assert.equal(emoji.text, 'a'.repeat(VISUAL_LIMITS.fallbackSourceChars - 1))
  assert.deepEqual(boundedSource('root = A()'), { text: 'root = A()', truncated: false })
})
