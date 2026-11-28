import { afterAll, afterEach, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import * as personal from '@/lib/personal-credentials'
import * as composio from '@/lib/personal-credentials/composio'
import { useModels } from '@/lib/test/doubles/models'

import type { PersonalCredential } from '@/models'

let filter: unknown
let credentials: PersonalCredential[] = []

useModels({
  personalCredentials: () => ({
    find: (query: unknown) => {
      filter = query

      return { limit: () => ({ toArray: async () => credentials }) }
    },
  }),
})
const { calendarEvents, readHomeCalendar } = await import('./calendar')
const now = new Date('2026-11-28T15:00:00Z')
const event = {
  id: 'event',
  summary: 'Planning',
  start: { dateTime: '2026-11-29T12:00:00-05:00' },
  end: { dateTime: '2026-11-29T13:00:00-05:00' },
  htmlLink: 'https://calendar.google.com/calendar/event?id=event',
}
const execute = spyOn(composio, 'executeComposioTool')
const grant = spyOn(personal, 'personalGoogleTokenOf')

afterEach(() => {
  credentials = []
  execute.mockReset()
  grant.mockReset()
})

test('calendar reads are bounded to the signed-in owner and issuing team', async () => {
  expect(await readHomeCalendar('team-a', 'owner-a', now)).toEqual({
    sources: [],
    hasMoreAccounts: false,
  })
  expect(filter).toEqual({ teamId: 'team-a', userId: 'owner-a', provider: 'google-calendar' })
  expect(execute).not.toHaveBeenCalled()
})

test('managed Calendar reads only events and never leaks a failed source response', async () => {
  credentials = [
    { _id: new ObjectId(), login: 'owner@example.com', composioAccountId: 'ca_owner' },
  ] as PersonalCredential[]
  execute.mockResolvedValue({ successful: true, data: { items: [event] }, error: null })
  const result = await readHomeCalendar('team-a', 'owner-a', now)

  expect(result.sources[0]?.state).toBe('current')
  expect(result.sources[0]?.events[0]?.title).toBe('Planning')
  expect(execute.mock.calls[0]?.[0]).toMatchObject({
    tool: 'GOOGLECALENDAR_EVENTS_LIST',
    connectedAccountId: 'ca_owner',
    composioUserId: 'team-a:owner-a',
    arguments: { calendarId: 'primary', singleEvents: true, orderBy: 'startTime', maxResults: 20 },
  })
  execute.mockResolvedValue({ successful: false, data: {}, error: 'secret provider detail' })
  const failed = await readHomeCalendar('team-a', 'owner-a', now)

  expect(failed.sources[0]).toMatchObject({ state: 'failed', checkedAt: null, events: [] })
  expect(JSON.stringify(failed)).not.toContain('secret')
})

test('an expired direct sign-in is failed, never a successful empty calendar', async () => {
  credentials = [{ _id: new ObjectId(), login: 'owner@example.com' }] as PersonalCredential[]
  grant.mockResolvedValue(null)
  expect((await readHomeCalendar('team-a', 'owner-a', now)).sources[0]?.state).toBe('failed')
})

test('event normalization preserves all-day dates and excludes cancellation and unsafe links', () => {
  const events = calendarEvents(
    {
      items: [
        event,
        {
          ...event,
          id: 'all-day',
          start: { date: '2026-11-29' },
          htmlLink: 'http://untrusted.example/event',
        },
        { ...event, status: 'cancelled' },
        { ...event, start: {} },
      ],
    },
    'owner',
  )

  expect(events).toHaveLength(2)
  expect(events[1]).toMatchObject({ start: '2026-11-29', allDay: true, url: null })
  expect(() => calendarEvents({ error: 'failed' }, 'owner')).toThrow()
  expect(calendarEvents({ items: [] }, 'owner')).toEqual([])
})

afterAll(() => {
  execute.mockRestore()
  grant.mockRestore()
})
