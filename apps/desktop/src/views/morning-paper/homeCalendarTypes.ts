export type HomeCalendarEvent = {
  id: string
  title: string
  start: string
  end: string | null
  allDay: boolean
  url: string | null
  account: string
}
export type HomeCalendarReading = {
  sources: {
    id: string
    account: string
    state: 'current' | 'failed'
    checkedAt: string | null
    events: HomeCalendarEvent[]
  }[]
  hasMoreAccounts: boolean
}

export type HomeActivityReading = {
  range: '7d' | '30d'
  timeZone: string
  checkedAt: string
  capped: boolean
  days: { date: string; active: number }[]
}
