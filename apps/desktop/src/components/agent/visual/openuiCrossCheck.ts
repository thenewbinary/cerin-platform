import { COMPONENTS_BY_NAME } from './openuiCatalog.ts'

import type { VisualElement, VisualValue } from './openuiGate.ts'
import type { ParseResult } from '@openuidev/lang-core'

/**
 * True when OpenUI's own parse of an admitted body is exactly the program the
 * host gate admitted: one plain component tree, no errors, nothing pending,
 * and no Query, Mutation, $state or runtime-picked root. Anything else means
 * the two readers disagree, and the visual is not rendered.
 */
export function openUIReadTheSame(
  result: ParseResult,
  admitted: { tree: VisualElement; statements: number },
): boolean {
  const { meta } = result

  return (
    result.root !== null &&
    result.rootExpression === undefined &&
    !meta.incomplete &&
    meta.errors.length === 0 &&
    meta.unresolved.length === 0 &&
    meta.orphaned.length === 0 &&
    meta.statementCount === admitted.statements &&
    result.queryStatements.length === 0 &&
    result.mutationStatements.length === 0 &&
    Object.keys(result.stateDeclarations).length === 0 &&
    sameValue(admitted.tree, result.root)
  )
}

function sameValue(expected: VisualValue, actual: unknown): boolean {
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((item, index) => sameValue(item, actual[index]))
    )
  if (expected !== null && typeof expected === 'object') return sameElement(expected, actual)

  return Object.is(expected, actual)
}

function sameElement(expected: VisualElement, actual: unknown): boolean {
  if (!actual || typeof actual !== 'object') return false
  const node = actual as { type?: unknown; typeName?: unknown; props?: unknown; partial?: unknown }

  if (node.type !== 'element' || node.typeName !== expected.typeName || Boolean(node.partial))
    return false
  if (!node.props || typeof node.props !== 'object') return false
  const props = node.props as Record<string, unknown>
  const params = COMPONENTS_BY_NAME.get(expected.typeName)?.params ?? []
  const declared = new Set(params.map((param) => param.name))

  // Nothing beyond the signature, even a key OpenUI would let through.
  if (Object.entries(props).some(([key, value]) => !declared.has(key) && value != null))
    return false

  return params.every((param) => {
    const got = props[param.name]

    return param.name in expected.props ? sameValue(expected.props[param.name], got) : got == null
  })
}
