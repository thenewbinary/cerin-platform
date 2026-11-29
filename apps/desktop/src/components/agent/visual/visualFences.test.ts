import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  mapOutsideVisualFences,
  sameFenceBody,
  scanVisualFences,
  visualFenceRole,
} from './visualFences.ts'

// Synthetic fixtures only: none of these are real messages.
const PROGRAM = 'root = Visual("T", "S", [t])\nt = Table("x", ["a"], [["1"]])'
const fence = (tag: string, body = PROGRAM, marker = '```') => `${marker}${tag}\n${body}\n${marker}`

test('one closed fence is found with its exact body; prose around it is untouched', () => {
  const text = `Before.\n\n${fence('openui-lang')}\n\nAfter.`
  const [found, ...rest] = scanVisualFences(text)

  assert.deepEqual(rest, [])
  assert.equal(found.body, PROGRAM)
  assert.equal(found.closed, true)
  assert.equal(text.slice(0, found.start), 'Before.\n\n')
  assert.equal(text.slice(found.end), '\nAfter.')
})

test('only the exact openui-lang tag on a backtick fence counts', () => {
  for (const tag of [
    'openui',
    'OpenUI-lang',
    'openui-lang-x',
    'openui-js',
    'openui-lang title="x"',
    'openui-lang {1}',
    'js',
    'json',
    'mermaid',
    'text',
  ])
    assert.deepEqual(scanVisualFences(fence(tag)), [], tag)
  assert.deepEqual(scanVisualFences(fence('openui-lang', PROGRAM, '~~~')), [], 'tilde fence')
  assert.equal(scanVisualFences(fence(' openui-lang ')).length, 1, 'spaces around the tag')
  assert.equal(scanVisualFences(fence('openui-lang', PROGRAM, '````')).length, 1, 'longer fence')
})

test('a fence inside another fence is an example, not a visual', () => {
  const example = `\`\`\`\`markdown\n${fence('openui-lang')}\n\`\`\`\``
  const tilde = `~~~text\n${fence('openui-lang')}\n~~~`
  const inMarkdownFence = `\`\`\`md\nSee:\n\`\`\`openui-lang\n${PROGRAM}\n\`\`\``

  assert.deepEqual(scanVisualFences(example), [])
  assert.deepEqual(scanVisualFences(tilde), [])
  // A ```openui-lang line inside a ``` fence is content (a closer carries no info string).
  assert.deepEqual(scanVisualFences(inMarkdownFence), [])
})

test('unfenced statements, inline code and HTML mentions are not fences', () => {
  assert.deepEqual(scanVisualFences(PROGRAM), [])
  assert.deepEqual(scanVisualFences('Use an `openui-lang` block like ```openui-lang inline.'), [])
  assert.deepEqual(scanVisualFences('<pre>```openui-lang\nroot = X()</pre>'), [])
  assert.deepEqual(
    scanVisualFences('    ```openui-lang\n    root = X()\n    ```'),
    [],
    'indented code',
  )
  assert.deepEqual(scanVisualFences('- ```openui-lang\n  root = X()\n  ```'), [], 'list item')
  assert.deepEqual(scanVisualFences('> ```openui-lang\n> root = X()\n> ```'), [], 'quote')
})

test('an unclosed fence runs to the end and is marked open', () => {
  const [found] = scanVisualFences(`Here:\n\`\`\`openui-lang\n${PROGRAM}`)

  assert.equal(found.closed, false)
  assert.equal(found.body, PROGRAM)
})

test('indentation up to three spaces is removed from the body; CRLF is tolerated', () => {
  const [indented] = scanVisualFences('  ```openui-lang\n  root = A()\n   b = 1\n  ```')

  assert.equal(indented.body, 'root = A()\n b = 1')
  const [crlf] = scanVisualFences('```openui-lang\r\nroot = A()\r\n```\r\n')

  assert.equal(crlf.body, 'root = A()')
  assert.equal(crlf.closed, true)
})

test('only the first fence of a part renders; a second, or an identical twin, stays code', () => {
  const second = PROGRAM.replace('"T"', '"U"')
  const fences = scanVisualFences(
    `${fence('openui-lang')}\nMiddle.\n${fence('openui-lang', second)}`,
  )

  assert.equal(fences.length, 2)
  assert.equal(visualFenceRole(`${PROGRAM}\n`, fences).kind, 'visual')
  assert.equal(visualFenceRole(`${second}\n`, fences).kind, 'literal')
  assert.equal(visualFenceRole('root = Other()', fences).kind, 'literal', 'unknown code')

  const twins = scanVisualFences(`${fence('openui-lang')}\n${fence('openui-lang')}`)

  assert.equal(visualFenceRole(PROGRAM, twins).kind, 'literal')
  assert.equal(visualFenceRole(PROGRAM, []).kind, 'literal')
})

test("Streamdown's trailing newline does not change which fence a block is", () => {
  assert.ok(sameFenceBody(`${PROGRAM}\n`, PROGRAM))
  assert.ok(sameFenceBody(`${PROGRAM}\r\n\n`, PROGRAM))
  assert.ok(!sameFenceBody(`${PROGRAM} x`, PROGRAM))
})

test('text outside visual fences can be rewritten while the fences stay byte-for-byte', () => {
  const text = `Hi @Ops.\n${fence('openui-lang', 'root = Visual("@Ops", "S", [])')}\nBye @Ops.`
  const out = mapOutsideVisualFences(text, (segment) => segment.replaceAll('@Ops', '[@Ops](#m)'))

  assert.equal(
    out,
    `Hi [@Ops](#m).\n${fence('openui-lang', 'root = Visual("@Ops", "S", [])')}\nBye [@Ops](#m).`,
  )
  assert.equal(
    mapOutsideVisualFences('plain @Ops', (s) => s.toUpperCase()),
    'PLAIN @OPS',
  )
})
