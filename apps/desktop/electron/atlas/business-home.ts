import { call } from './client'

export function homeCalendar(teamId: string): Promise<unknown> {
  return call('GET', `/teams/${encodeURIComponent(teamId)}/business-home/calendar`, undefined, {
    timeoutMs: 40_000,
    retry: false,
  })
}

export function homeActivity(teamId: string, range: string, timeZone: string): Promise<unknown> {
  const query = new URLSearchParams({ range, timeZone })

  return call(
    'GET',
    `/teams/${encodeURIComponent(teamId)}/business-home/activity?${query.toString()}`,
  )
}
