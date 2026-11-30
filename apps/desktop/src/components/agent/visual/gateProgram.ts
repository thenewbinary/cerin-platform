import { fail } from './gateCore.ts'
import { COMPONENTS_BY_NAME, VISUAL_LIMITS } from './openuiCatalog.ts'

import type { Token, VisualElement, VisualValue } from './gateCore.ts'
import type { ComponentSpec, Param, ParamSpec } from './openuiCatalog.ts'

export type Node =
  | { k: 'str'; v: string }
  | { k: 'num'; v: number }
  | { k: 'bool'; v: boolean }
  | { k: 'null' }
  | { k: 'arr'; els: Node[] }
  | { k: 'comp'; name: string; args: Node[] }
  | { k: 'ref'; n: string }

export type Statement = { name: string; value: Node }

const LITERALS: Partial<Record<Token['t'], (token: Token) => Node>> = {
  str: (token) => ({ k: 'str', v: (token as { v: string }).v }),
  num: (token) => ({ k: 'num', v: (token as { v: number }).v }),
  bool: (token) => ({ k: 'bool', v: (token as { v: boolean }).v }),
  null: () => ({ k: 'null' }),
  ident: (token) => ({ k: 'ref', n: (token as { v: string }).v }),
}

/** `name = value` statements, one per line; values may span lines inside brackets. */
export function parseProgram(tokens: Token[]): Statement[] {
  let pos = 0
  const peek = (): Token | undefined => tokens.at(pos)
  const skipNewlines = () => {
    while (peek()?.t === 'nl') pos++
  }
  const take = (t: Token['t']): Token => {
    const token = peek()

    if (token?.t !== t) return fail('invalid', `expected ${t}, found ${token?.t ?? 'end'}`)
    pos++

    return token
  }
  const list = (close: ']' | ')', depth: number): Node[] => {
    const items: Node[] = []

    skipNewlines()
    while (peek()?.t !== close) {
      if (items.length > 0) {
        take(',')
        skipNewlines()
      }
      items.push(value(depth))
      skipNewlines()
    }
    pos++

    return items
  }
  const value = (depth: number): Node => {
    if (depth > VISUAL_LIMITS.depth) fail('tooLarge', 'nesting depth')
    const token = peek()

    if (!token) return fail('invalid', 'unexpected end')
    pos++
    const literal = LITERALS[token.t]

    if (literal) return literal(token)
    if (token.t === '[') return { k: 'arr', els: list(']', depth + 1) }
    if (token.t !== 'type') return fail('invalid', `unexpected ${token.t}`)
    take('(')

    return { k: 'comp', name: token.v, args: list(')', depth + 1) }
  }
  const statements: Statement[] = []

  skipNewlines()
  while (pos < tokens.length) {
    if (statements.length >= VISUAL_LIMITS.statements) fail('tooLarge', 'statement count')
    const name = take('ident') as { v: string }

    take('=')
    statements.push({ name: name.v, value: value(1) })
    if (pos < tokens.length) take('nl')
    skipNewlines()
  }

  return statements
}

type Bounds = { min: number; max: number }

function text(node: Node, max: number, where: string): string {
  if (node.k !== 'str') return fail('invalid', `${where} must be text`)
  if (node.v.length > max) fail('tooLarge', `${where} is longer than ${String(max)}`)

  return node.v
}

/** A table cell that is not text: a number, or null for an unknown value. */
function scalar(node: Node, where: string): number | null {
  if (node.k !== 'null' && node.k !== 'num')
    fail('invalid', `${where} cells are text, numbers or null`)

  return node.k === 'num' ? node.v : null
}

/** Rules a signature cannot express: one value per label, one cell per column. */
function crossCheck(name: string, props: Record<string, VisualValue>): void {
  if (name === 'LineChart' || name === 'AreaChart' || name === 'BarChart') {
    const labels = props.labels as string[]

    for (const series of props.series as VisualElement[])
      if ((series.props.values as VisualValue[]).length !== labels.length)
        fail('invalid', `${name} series needs one value per label`)
  }
  if (name === 'Table') {
    const columns = (props.columns as string[]).length

    for (const row of props.rows as VisualValue[][])
      if (row.length !== columns) fail('invalid', 'Table rows need one cell per column')
  }
}

/**
 * Expands references against the catalog into the tree OpenUI should
 * materialize. Shared references expand each time they are used, so the node
 * budget also stops a small program that would expand into a huge one.
 */
export class Expander {
  private readonly byName = new Map<string, Node>()
  private readonly visiting = new Set<string>()
  readonly reached = new Set<string>()
  private nodes = 0

  constructor(statements: Statement[]) {
    for (const statement of statements) {
      if (this.byName.has(statement.name)) fail('invalid', `duplicate statement ${statement.name}`)
      this.byName.set(statement.name, statement.value)
    }
  }

  /** Follows references to a literal or call, refusing unresolved names and cycles. */
  private resolve<T extends VisualValue>(node: Node, within: (resolved: Node) => T): T {
    this.nodes++
    if (this.nodes > VISUAL_LIMITS.nodes) fail('tooLarge', 'expanded node count')
    if (node.k !== 'ref') return within(node)
    const target = this.byName.get(node.n)

    if (!target || node.n === 'root') return fail('invalid', `unresolved reference ${node.n}`)
    if (this.visiting.has(node.n)) fail('invalid', `reference cycle through ${node.n}`)
    this.visiting.add(node.n)
    this.reached.add(node.n)
    const out = this.resolve(target, within)

    this.visiting.delete(node.n)

    return out
  }

  element(node: Node, allowed: readonly string[], depth: number): VisualElement {
    if (depth > VISUAL_LIMITS.depth) fail('tooLarge', 'expanded depth')

    return this.resolve(node, (resolved) => {
      const spec = resolved.k === 'comp' ? COMPONENTS_BY_NAME.get(resolved.name) : undefined

      if (resolved.k !== 'comp' || !spec || !allowed.includes(spec.name))
        fail('invalid', `expected ${allowed.join(' or ')}`)

      return this.call(spec, (resolved as { args: Node[] }).args, depth)
    })
  }

  private call(spec: ComponentSpec, args: Node[], depth: number): VisualElement {
    if (args.length > spec.params.length) fail('invalid', `${spec.name} has too many arguments`)
    const props: Record<string, VisualValue> = {}

    spec.params.forEach((param, index) => {
      const arg = args.at(index)

      if (arg === undefined) {
        if (param.required) fail('invalid', `${spec.name}.${param.name} is required`)

        return
      }
      const value = this.param(spec, param, arg, depth + 1)

      if (value !== null) props[param.name] = value
      else if (param.required) fail('invalid', `${spec.name}.${param.name} is required`)
    })
    crossCheck(spec.name, props)

    return { type: 'element', typeName: spec.name, props }
  }

  private param(spec: ComponentSpec, param: Param, node: Node, depth: number): VisualValue {
    const where = `${spec.name}.${param.name}`

    return this.resolve(node, (resolved): VisualValue =>
      resolved.k === 'null' ? null : this.typed(param.spec, resolved, depth, where),
    )
  }

  private typed(spec: ParamSpec, node: Node, depth: number, where: string): VisualValue {
    return this.readers[spec.kind](spec as never, node, depth, where)
  }

  /** One reader per argument kind; each checks the value and returns it as data. */
  private readonly readers: {
    [K in ParamSpec['kind']]: (
      spec: Extract<ParamSpec, { kind: K }>,
      node: Node,
      depth: number,
      where: string,
    ) => VisualValue
  } = {
    string: (spec, node, _depth, where) => text(node, spec.max, where),
    number: (_spec, node, _depth, where) => {
      if (node.k !== 'num') fail('invalid', `${where} must be a number`)

      return (node as { v: number }).v
    },
    boolean: (_spec, node, _depth, where) => {
      if (node.k !== 'bool') fail('invalid', `${where} must be true or false`)

      return (node as { v: boolean }).v
    },
    enum: (spec, node, _depth, where) => {
      const value = text(node, 40, where)

      if (!spec.values.includes(value)) fail('invalid', `${where} is not allowed`)

      return value
    },
    strings: (spec, node, depth, where) =>
      this.array(node, depth, where, spec, (item) =>
        this.resolve(item, (leaf): VisualValue => text(leaf, spec.maxLength, where)),
      ),
    numbers: (spec, node, depth, where) =>
      this.array(node, depth, where, spec, (item) => this.nullableNumber(item, where)),
    cells: (spec, node, depth, where) =>
      this.array(node, depth, where, { min: 0, max: spec.maxRows }, (row) =>
        this.resolve(row, (cells): VisualValue[] =>
          this.array(cells, depth + 1, where, { min: 1, max: spec.maxCells }, (cell) =>
            this.cell(cell, spec.maxLength, where),
          ),
        ),
      ),
    children: (spec, node, depth, where) =>
      this.array(node, depth, where, spec, (item) => this.element(item, spec.of, depth + 1)),
  }

  private nullableNumber(node: Node, where: string): VisualValue {
    return this.resolve(node, (leaf) => {
      if (leaf.k !== 'null' && leaf.k !== 'num') fail('invalid', `${where} holds numbers or null`)

      return leaf.k === 'num' ? leaf.v : null
    })
  }

  private cell(node: Node, maxLength: number, where: string): VisualValue {
    return this.resolve(node, (leaf) =>
      leaf.k === 'str' ? text(leaf, maxLength, where) : scalar(leaf, where),
    )
  }

  private array(
    node: Node,
    depth: number,
    where: string,
    bounds: Bounds,
    item: (node: Node) => VisualValue,
  ): VisualValue[] {
    if (depth > VISUAL_LIMITS.depth) fail('tooLarge', 'expanded depth')
    if (node.k !== 'arr') return fail('invalid', `${where} must be a list`)
    if (node.els.length > bounds.max) fail('tooLarge', `${where} has too many items`)
    if (node.els.length < bounds.min) fail('invalid', `${where} has too few items`)

    return node.els.map(item)
  }
}
