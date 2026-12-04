import { afterEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'

import { inviteLandingPage } from './invite-landing'

const originalWebUrl = config.auth.publicWebUrl

afterEach(() => {
  config.auth.publicWebUrl = originalWebUrl
})

describe('inviteLandingPage', () => {
  test('names the team and offers open + download actions', () => {
    const html = inviteLandingPage('Acme')

    expect(html).toContain('Join <b>Acme</b> on Cerin')
    expect(html).toContain('href="cerin://open"')
    expect(html).toContain('href="https://cerin.ai/download"')
    // The auto-launch script fires the same deep link the button offers.
    expect(html).toContain('location.href = "cerin://open"')
  })

  test('uses the public download URL with a different web host', () => {
    config.auth.publicWebUrl = 'https://platform.cerin.ai'

    expect(inviteLandingPage('Acme')).toContain('href="https://cerin.ai/download"')
  })

  test('falls back to a generic heading without a team name', () => {
    for (const value of [null, '', '   ']) {
      expect(inviteLandingPage(value)).toContain('Join your team on Cerin')
    }
  })

  test('uses the monochrome Cerin tokens and mark, with no brand purple', () => {
    const html = inviteLandingPage('Acme')

    for (const purple of ['#7d36ec', '#5621aa', '#8b46f2']) {
      expect(html.toLowerCase()).not.toContain(purple)
    }
    expect(html).toContain('color-scheme:dark light')
    expect(html).toContain('--action:#F7F7F8;--action-ink:#0E0E10')
    expect(html).toContain('@media (prefers-color-scheme:light)')
    expect(html).toContain('<path fill="currentColor"')
    expect(html).not.toContain('\u2014')
  })

  test('escapes HTML in the team name', () => {
    const html = inviteLandingPage('<script>alert(1)</script>')

    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(inviteLandingPage(`"Tom" & Jerry's`)).toContain(
      'Join <b>&quot;Tom&quot; &amp; Jerry&#39;s</b> on Cerin',
    )
  })
})
