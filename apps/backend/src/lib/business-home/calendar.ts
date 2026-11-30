import { AppError } from '@/lib/errors'
import { personalGoogleTokenOf } from '@/lib/personal-credentials'
import { composioUserId, executeComposioTool } from '@/lib/personal-credentials/composio'
import { personalCredentials } from '@/models'

export type HomeCalendarEvent = {
  id: string
  title: string
  start: string
  end: string | null
  allDay: boolean
  url: string | null
  account: string
}
export type HomeCalendarSource = {
  id: string
  account: string
  state: 'current' | 'failed'
  checkedAt: string | null
  events: HomeCalendarEvent[]
}
const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

/** Keep only display fields. Invalid provider responses must not become an empty calendar. */
export function calendarEvents(raw: unknown, account: string): HomeCalendarEvent[] {
  const response = object(raw)
  const items = response?.items

  if (!Array.isArray(items))
    throw new AppError(502, 'calendar_invalid_response', 'Calendar returned an unreadable response')

  return items.flatMap((item) => {
    const event = object(item)

    if (!event || event.status === 'cancelled') return []
    const start = object(event.start)
    const end = object(event.end)
    const at = start?.dateTime ?? start?.date

    if (typeof event.id !== 'string' || typeof at !== 'string' || !Number.isFinite(Date.parse(at)))
      return []
    const endAt = end?.dateTime ?? end?.date
    let url: string | null = null

    if (typeof event.htmlLink === 'string') {
      try {
        const parsed = new URL(event.htmlLink)

        if (
          parsed.protocol === 'https:' &&
          ['calendar.google.com', 'www.google.com'].includes(parsed.hostname)
        )
          url = parsed.href
      } catch {
        /* Invalid provider link. */
      }
    }

    return [
      {
        id: event.id,
        title: typeof event.summary === 'string' ? event.summary : 'Calendar event',
        start: at,
        end: typeof endAt === 'string' ? endAt : null,
        allDay: typeof start?.date === 'string',
        url,
        account,
      },
    ]
  })
}

export async function readHomeCalendar(teamId: string, userId: string, now = new Date()) {
  // No connection or owner ID comes from the request. Grants stay in their issuing team.
  const credentials = await personalCredentials()
    .find({ userId, teamId, provider: 'google-calendar' })
    .limit(9)
    .toArray()
  const sources = await Promise.all(
    credentials.slice(0, 8).map(async (credential): Promise<HomeCalendarSource> => {
      const source = {
        id: credential._id.toHexString(),
        account: credential.login ?? 'Google Calendar',
      }

      try {
        const parameters = {
          calendarId: 'primary',
          timeMin: now.toISOString(),
          timeMax: new Date(now.getTime() + 7 * 86_400_000).toISOString(),
          singleEvents: true,
          orderBy: 'startTime',
          maxResults: 20,
        }
        let result: unknown

        if (credential.composioAccountId) {
          const response = await executeComposioTool({
            tool: 'GOOGLECALENDAR_EVENTS_LIST',
            connectedAccountId: credential.composioAccountId,
            composioUserId: composioUserId(teamId, userId),
            arguments: parameters,
          })

          if (!response.successful)
            throw new AppError(502, 'calendar_read_failed', 'Calendar could not refresh')
          result = response.data
        } else {
          const grant = await personalGoogleTokenOf(credential)

          if (!grant)
            throw new AppError(401, 'calendar_sign_in_required', 'Sign in to Calendar again')
          const query = new URLSearchParams(
            Object.entries(parameters)
              .filter(([key]) => key !== 'calendarId')
              .map(([key, value]): [string, string] => [key, String(value)]),
          )
          const response = await fetch(
            `https://www.googleapis.com/calendar/v3/calendars/primary/events?${query.toString()}`,
            {
              headers: { Authorization: `Bearer ${grant.token}` },
              redirect: 'error',
              signal: AbortSignal.timeout(8000),
            },
          )

          if (!response.ok)
            throw new AppError(502, 'calendar_read_failed', 'Calendar could not refresh')
          result = await response.json()
        }

        return {
          ...source,
          state: 'current',
          checkedAt: new Date().toISOString(),
          events: calendarEvents(result, source.account),
        }
      } catch {
        // Do not send provider errors (which may contain credentials) to the renderer.
        return { ...source, state: 'failed', checkedAt: null, events: [] }
      }
    }),
  )

  return { sources, hasMoreAccounts: credentials.length > 8 }
}
