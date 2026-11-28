import { LOOKBACK_DAYS } from '@/lib/agent/agent-stats'
import { localDay, zoneClock } from '@/lib/agent/agent-stats-time'
import { recentTeamTurns } from '@/lib/agent/team-turns'

import type { RecentTurns } from '@/lib/agent/team-turns'

const DAY_MS = 86_400_000

/** Exact local days from transcript intervals, not the heatmap's coarse cached slots. */
export function dailyHomeActivity(read: RecentTurns, range: '7d' | '30d', timeZone: string) {
  const local = zoneClock(timeZone)
  const last = localDay(local(read.now))
  const count = range === '7d' ? 7 : 30
  const first = last - count + 1
  const days = Array.from({ length: count }, (_, index) => ({
    day: first + index,
    sessions: new Set<string>(),
  }))

  for (const { session, turns } of read.sessions) {
    for (const [from, to] of turns) {
      if (!Number.isFinite(from) || !Number.isFinite(to) || from > read.now || to < from) continue
      const start = Math.max(first, localDay(local(from)))
      const end = Math.min(last, localDay(local(Math.min(to, read.now))))

      for (let day = start; day <= end; day++) days[day - first]?.sessions.add(session.sessionId)
    }
  }

  return {
    range,
    timeZone,
    checkedAt: new Date(read.now).toISOString(),
    capped: read.capped,
    days: days.map(({ day, sessions }) => ({
      date: new Date(day * DAY_MS).toISOString().slice(0, 10),
      active: sessions.size,
    })),
  }
}

export async function readHomeActivity(teamId: string, range: '7d' | '30d', timeZone: string) {
  return dailyHomeActivity(await recentTeamTurns(teamId, LOOKBACK_DAYS + 1), range, timeZone)
}
