import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentCredentialOptions, AgentCredentialSelection } from '../../../api'
import type { ReactNode } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

// Base UI's menu does not render in happy-dom: a checkbox per item keeps what the list passes.
const realMenu = await import('../../ui/menu')

mock.module('../../ui/menu', () => ({
  ...realMenu,
  MenuCheckboxItem: ({
    checked,
    onCheckedChange,
    children,
  }: {
    checked: boolean
    onCheckedChange: (checked: boolean) => void
    children: ReactNode
  }) =>
    createElement(
      'label',
      { 'data-row': '' },
      createElement('input', {
        type: 'checkbox',
        checked,
        onChange: (event: { target: { checked: boolean } }) =>
          onCheckedChange(event.target.checked),
      }),
      children,
    ),
}))

mock.module('../../ui/toast', () => ({ toast: { apiError() {}, error() {}, success() {} } }))
mock.module('../../../api', () => ({ api: {} }))

const { createRoot } = await import('react-dom/client')
const { CredentialSelectorSectionList } = await import('./credentialSelectorButtonSections')
const { useCredentialSections } = await import('./credentialSelectorButtonHooks')
const { EMPTY_CREDENTIAL_OPTIONS } = await import('./constants')
const { emptyCredentialAccess } = await import('./credentialAccess')

test('one checkbox per provider, however many accounts, with the server name and no ids', async () => {
  const options: AgentCredentialOptions = {
    ...EMPTY_CREDENTIAL_OPTIONS,
    personalCredentials: [
      { provider: 'composio:quickbooks', login: 'a@example.com', name: 'QuickBooks' },
      { provider: 'composio:quickbooks', login: 'b@example.com', name: 'QuickBooks' },
      // Not in any loaded catalog page; the options alone make it selectable.
      { provider: 'composio:brand_new_app', login: null, name: 'Brand New App' },
      { provider: 'gmail', login: 'me@example.com' },
    ],
  }
  const changes: AgentCredentialSelection[] = []
  let value = emptyCredentialAccess()
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  function List() {
    const sections = useCredentialSections(options)

    return createElement(CredentialSelectorSectionList, {
      sections,
      value,
      unseen: undefined,
      showOwn: true,
      personal: null,
      options,
      onChange: (next: AgentCredentialSelection) => {
        changes.push(next)
        value = next
      },
    })
  }
  await act(async () => root.render(createElement(List)))
  // What a reader hears: the decorative initial tile is aria-hidden.
  const spoken = (row: Element) => {
    const copy = row.cloneNode(true) as Element

    for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove()

    return copy.textContent
  }
  const rows = [...container.querySelectorAll('[data-row]')].map(spoken)

  assert.deepEqual(rows, [
    'Gmail · You (me@example.com) · Personal',
    'Brand New App · Your personal account',
    'QuickBooks · You (a@example.com) · Personal+1 more',
  ])
  assert.doesNotMatch(container.textContent ?? '', /composio|null/)

  const quickbooks = container.querySelectorAll('input')[2] as unknown as HTMLInputElement

  await act(async () => quickbooks.click())
  assert.deepEqual(changes.at(-1)?.personalCredentialIds, ['composio:quickbooks'])
  await act(async () => root.unmount())
})
