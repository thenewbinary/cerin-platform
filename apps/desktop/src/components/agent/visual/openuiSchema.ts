import { z } from 'zod/v4'

import { VISUAL_COMPONENTS, VISUAL_LIMITS } from './openuiCatalog.ts'

import type { ComponentSpec, Param } from './openuiCatalog.ts'

/**
 * Zod schemas built from the catalog, two ways:
 *
 * - `promptSchema` is what OpenUI reads to print signatures and map
 *   positional arguments to names. Key order is the argument order.
 * - `normalizer` is what each renderer runs on the props OpenUI hands it.
 *   OpenUI's own check keeps undeclared keys and skips lengths and ranges, so
 *   this is the boundary: unknown keys are dropped, every limit is enforced,
 *   and numbers must be finite and in range.
 */

/** A child component as OpenUI hands it to a renderer, before it is rendered. */
export type ElementChild = { type: 'element'; typeName: string; props: Record<string, unknown> }

const finite = z
  .number()
  .refine(Number.isFinite)
  .refine((value) => Math.abs(value) <= VISUAL_LIMITS.magnitude)

function normalizedField(param: Param): z.ZodType {
  const { spec } = param
  let field: z.ZodType

  switch (spec.kind) {
    case 'string':
      field = z.string().max(spec.max)
      break
    case 'number':
      field = param.nullable ? finite.nullable() : finite
      break
    case 'boolean':
      field = z.boolean()
      break
    case 'enum':
      field = z.enum(spec.values as [string, ...string[]])
      break
    case 'strings':
      field = z.array(z.string().max(spec.maxLength)).min(spec.min).max(spec.max)
      break
    case 'numbers':
      field = z.array(finite.nullable()).min(spec.min).max(spec.max)
      break
    case 'cells':
      field = z
        .array(
          z
            .array(z.union([z.string().max(spec.maxLength), finite, z.null()]))
            .min(1)
            .max(spec.maxCells),
        )
        .max(spec.maxRows)
      break
    case 'children':
      field = z
        .array(
          z.object({
            type: z.literal('element'),
            typeName: z.enum(spec.of as [string, ...string[]]),
            props: z.record(z.string(), z.unknown()),
          }),
        )
        .min(spec.min)
        .max(spec.max)
      break
  }

  // An optional argument may be left out or written as null; both mean "not given".
  return param.required ? field : field.nullish().transform((value) => value ?? undefined)
}

const normalizers = new Map(
  VISUAL_COMPONENTS.map((component) => [
    component.name,
    // z.object strips keys it does not declare, so nothing undeclared reaches a renderer.
    z.object(Object.fromEntries(component.params.map((p) => [p.name, normalizedField(p)]))),
  ]),
)

/** The declared, checked props of one component, or null when any of them fails. */
export function normalizeProps(name: string, props: unknown): Record<string, unknown> | null {
  const result = normalizers.get(name)?.safeParse(props)

  return result?.success ? result.data : null
}

/** Schemas for OpenUI's prompt and parser; `refs` holds each defined child's `.ref`. */
export function promptSchema(component: ComponentSpec, refs: Map<string, z.ZodType>): z.ZodObject {
  const field = (param: Param): z.ZodType => {
    const { spec } = param
    let out: z.ZodType

    switch (spec.kind) {
      case 'string':
        out = z.string()
        break
      case 'number':
        out = param.nullable ? z.number().nullable() : z.number()
        break
      case 'boolean':
        out = z.boolean()
        break
      case 'enum':
        out = z.enum(spec.values as [string, ...string[]])
        break
      case 'strings':
        out = z.array(z.string())
        break
      case 'numbers':
        out = z.array(z.number().nullable())
        break
      case 'cells':
        out = z.array(z.array(z.union([z.string(), z.number(), z.null()])))
        break
      case 'children': {
        const options = spec.of.map((name) => refs.get(name)!)

        out = z.array(options.length === 1 ? options[0] : z.union(options))
        break
      }
    }

    return (param.required ? out : out.optional()).describe(param.description)
  }

  return z.object(Object.fromEntries(component.params.map((p) => [p.name, field(p)])))
}

/** Children before parents, so each parent can name its children's refs. */
export function componentsLeavesFirst(): ComponentSpec[] {
  const ordered: ComponentSpec[] = []
  const placed = new Set<string>()
  const byName = new Map(VISUAL_COMPONENTS.map((c) => [c.name, c]))
  const place = (component: ComponentSpec) => {
    if (placed.has(component.name)) return
    for (const param of component.params)
      if (param.spec.kind === 'children')
        for (const child of param.spec.of) place(byName.get(child)!)
    placed.add(component.name)
    ordered.push(component)
  }

  for (const component of VISUAL_COMPONENTS) place(component)

  return ordered
}

/** Synthetic example programs for the prompt; their labels are placeholders, never data. */
export const VISUAL_EXAMPLES = [
  [
    'root = Visual("Example title", "Source name", [stats, trend, table], "Read time")',
    'stats = StatRow([Stat("Label A", 12, "ms"), Stat("Label B", null, "", "Not reported")])',
    'trend = LineChart("Chart title", ["Day 1", "Day 2", "Day 3"], [Series("Series A", [3, 5, null])], "ms")',
    'table = Table("Table title", ["Name", "Value"], [["Row A", 1], ["Row B", null]])',
  ].join('\n'),
  [
    'root = Visual("Example title", "Source name", [usage, states])',
    'usage = BarChart("Chart title", ["Group 1", "Group 2"], [Series("Series A", [4, 2]), Series("Series B", [1, 3])], "", true)',
    'states = StatusList("List title", [StatusItem("Item A", "State words", "ok"), StatusItem("Item B", "State words", "unknown", "Short note")])',
  ].join('\n'),
] as const

/** Prompt options: inline fences only, and none of OpenUI's tools, bindings or built-in functions. */
export const VISUAL_PROMPT_OPTIONS = {
  inlineMode: true,
  toolCalls: false,
  bindings: false,
  builtinFunctions: false,
  examples: [...VISUAL_EXAMPLES],
} as const

type Define<C> = (config: {
  name: string
  props: z.ZodObject
  description: string
  component: C
}) => { ref: unknown }

/**
 * Defines every catalog component with `define` (OpenUI's defineComponent),
 * children first so parents can reference them. The renderer for each name
 * comes from `component`.
 */
export function defineVisualComponents<C, D extends { ref: unknown }>(
  define: (config: { name: string; props: z.ZodObject; description: string; component: C }) => D,
  component: (name: string) => C,
): D[] {
  const refs = new Map<string, z.ZodType>()

  return componentsLeavesFirst().map((spec) => {
    const defined = (define as Define<C>)({
      name: spec.name,
      props: promptSchema(spec, refs),
      description: spec.description,
      component: component(spec.name),
    }) as D

    refs.set(spec.name, defined.ref as z.ZodType)

    return defined
  })
}
