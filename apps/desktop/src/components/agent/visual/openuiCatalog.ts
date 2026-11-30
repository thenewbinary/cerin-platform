/**
 * The one list of what an inline visual may contain. The host gate, the Zod
 * schemas OpenUI reads, the render-time normalizers and the agent guidance are
 * all derived from it, so they cannot drift apart.
 *
 * Plain TypeScript with no imports: the gate that uses it ships in the main
 * bundle, and node's test runner loads it directly.
 */

/** The fence info string an agent writes, exactly as upstream OpenUI's inline mode prints it. */
export const OPENUI_FENCE_LANGUAGE = 'openui-lang'

export const OPENUI_ROOT = 'Visual'

/** Whole-block budgets, checked before any parse. */
export const VISUAL_LIMITS = {
  /** UTF-8 bytes of the fenced body. */
  bytes: 16 * 1024,
  lines: 400,
  statements: 64,
  /** Calls and arrays nested inside one another, counted from `root`. */
  depth: 8,
  /** Every value in the tree once references are expanded (shared references count each time). */
  nodes: 6000,
  /** A number's magnitude. Larger values, NaN and Infinity are refused. */
  magnitude: 1e15,
  /** Characters of the bounded source shown when a visual cannot render. */
  fallbackSourceChars: 4000,
  fallbackSourceLines: 60,
} as const

export type ParamSpec =
  | { kind: 'string'; max: number }
  | { kind: 'number' }
  | { kind: 'boolean' }
  | { kind: 'enum'; values: readonly string[] }
  | { kind: 'strings'; min: number; max: number; maxLength: number }
  | { kind: 'numbers'; min: number; max: number }
  | { kind: 'cells'; maxRows: number; maxCells: number; maxLength: number }
  | { kind: 'children'; of: readonly string[]; min: number; max: number }

export type Param = {
  name: string
  required: boolean
  /** `number` may also be null where `nullable` is set (an unknown value, never 0). */
  nullable?: boolean
  spec: ParamSpec
  description: string
}

export type ComponentSpec = {
  name: string
  description: string
  params: readonly Param[]
}

const text = (max: number): ParamSpec => ({ kind: 'string', max })

const BLOCKS = ['StatRow', 'LineChart', 'AreaChart', 'BarChart', 'Table', 'StatusList'] as const

const chartParams = (stackable: boolean): Param[] => [
  { name: 'title', required: true, spec: text(120), description: 'What the chart shows' },
  {
    name: 'labels',
    required: true,
    spec: { kind: 'strings', min: 1, max: 366, maxLength: 40 },
    description: 'X-axis labels, one per point',
  },
  {
    name: 'series',
    required: true,
    spec: { kind: 'children', of: ['Series'], min: 1, max: 6 },
    description: 'One Series per line, area or bar group',
  },
  {
    name: 'unit',
    required: false,
    spec: text(16),
    description: 'Unit of every value, such as "ms" or "%"',
  },
  ...(stackable
    ? [
        {
          name: 'stacked',
          required: false,
          spec: { kind: 'boolean' },
          description: 'Stack the series as parts of a whole',
        } satisfies Param,
      ]
    : []),
]

export const VISUAL_COMPONENTS: readonly ComponentSpec[] = [
  {
    name: 'Visual',
    description: 'The card that holds every visual. Always the root.',
    params: [
      { name: 'title', required: true, spec: text(120), description: 'Card title' },
      {
        name: 'source',
        required: true,
        spec: text(200),
        description: 'Where the values came from, shown as "Source: …"',
      },
      {
        name: 'children',
        required: true,
        spec: { kind: 'children', of: BLOCKS, min: 1, max: 6 },
        description: 'The blocks inside the card, top to bottom',
      },
      {
        name: 'asOf',
        required: false,
        spec: text(60),
        description: 'When the values were read, shown as "As of …"',
      },
    ],
  },
  {
    name: 'StatRow',
    description: 'A row of headline numbers',
    params: [
      {
        name: 'stats',
        required: true,
        spec: { kind: 'children', of: ['Stat'], min: 1, max: 4 },
        description: 'One Stat per number',
      },
    ],
  },
  {
    name: 'Stat',
    description: 'One headline number',
    params: [
      { name: 'label', required: true, spec: text(80), description: 'What the number counts' },
      {
        name: 'value',
        // OpenUI refuses null for a required prop, so an unknown value is an omitted or null optional one.
        required: false,
        nullable: true,
        spec: { kind: 'number' },
        description: 'The number, or null when it is unknown',
      },
      { name: 'unit', required: false, spec: text(16), description: 'Unit such as "ms" or "%"' },
      {
        name: 'detail',
        required: false,
        spec: text(160),
        description: 'A short note under the number',
      },
    ],
  },
  { name: 'LineChart', description: 'A trend over ordered labels', params: chartParams(false) },
  { name: 'AreaChart', description: 'A trend with filled areas', params: chartParams(true) },
  { name: 'BarChart', description: 'Values compared across labels', params: chartParams(true) },
  {
    name: 'Series',
    description: 'One named series of a chart',
    params: [
      { name: 'name', required: true, spec: text(60), description: 'Series name in the legend' },
      {
        name: 'values',
        required: true,
        spec: { kind: 'numbers', min: 1, max: 366 },
        description: 'One value per label, in order; null where a value is unknown',
      },
    ],
  },
  {
    name: 'Table',
    description: 'A read-only table',
    params: [
      { name: 'title', required: true, spec: text(120), description: 'What the table lists' },
      {
        name: 'columns',
        required: true,
        spec: { kind: 'strings', min: 1, max: 12, maxLength: 60 },
        description: 'Column headers',
      },
      {
        name: 'rows',
        required: true,
        spec: { kind: 'cells', maxRows: 50, maxCells: 12, maxLength: 120 },
        description: 'Rows of cells, one cell per column: text, a number, or null when unknown',
      },
    ],
  },
  {
    name: 'StatusList',
    description: 'A list of named states',
    params: [
      { name: 'title', required: true, spec: text(120), description: 'What the list covers' },
      {
        name: 'items',
        required: true,
        spec: { kind: 'children', of: ['StatusItem'], min: 1, max: 20 },
        description: 'One StatusItem per entry',
      },
    ],
  },
  {
    name: 'StatusItem',
    description: 'One named state',
    params: [
      { name: 'label', required: true, spec: text(80), description: 'What has the state' },
      {
        name: 'state',
        required: true,
        spec: text(40),
        description: 'The state in words, such as "Running"',
      },
      {
        name: 'tone',
        required: true,
        spec: { kind: 'enum', values: ['ok', 'warning', 'critical', 'unknown'] },
        description: 'Marker colour; the state words are always shown too',
      },
      {
        name: 'detail',
        required: false,
        spec: text(160),
        description: 'A short note beside the state',
      },
    ],
  },
]

export const COMPONENTS_BY_NAME: ReadonlyMap<string, ComponentSpec> = new Map(
  VISUAL_COMPONENTS.map((component) => [component.name, component]),
)
