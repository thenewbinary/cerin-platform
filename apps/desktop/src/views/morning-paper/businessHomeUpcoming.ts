import { nextHomeTriggers } from './businessHomeModel.ts'

import type { HomeCalendarEvent, HomeCalendarReading } from './homeCalendarTypes.ts'
import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'

export type HomeOwner =
  | { kind: 'bot' | 'conversation'; id: string; name: string; row: AgentConversation }
  | { kind: 'you' }
  | { kind: 'unknown' }

export type HomeUpcoming = {
  id: string
  source: 'schedule' | 'calendar'
  title: string
  start: number
  allDay: boolean
  owner: HomeOwner
  ownerKey: string
  /** Where the schedule is managed: the conversation it delivers into. */
  sessionId?: string
  trigger?: AgentTrigger
  event?: HomeCalendarEvent
}

/** Bot schedules and the member's own calendar, each keeping who it belongs to. */
export function homeUpcoming(
  triggers: readonly AgentTrigger[],
  calendar: HomeCalendarReading | undefined,
  ownerOf: (sessionId: string | undefined) => HomeOwner,
  now: number,
): HomeUpcoming[] {
  const schedules = nextHomeTriggers(triggers, now).map((trigger): HomeUpcoming => {
    const sessionId = trigger.targetSessionId ?? trigger.sourceContext?.sessionId
    const owner = ownerOf(sessionId)

    return {
      id: `schedule:${trigger.id}`,
      source: 'schedule',
      title: trigger.name,
      start: Date.parse(trigger.nextRunAt!),
      allDay: false,
      owner,
      ownerKey: owner.kind === 'bot' || owner.kind === 'conversation' ? owner.id : owner.kind,
      sessionId,
      trigger,
    }
  })
  const events = (calendar?.sources ?? []).flatMap((source) =>
    source.state === 'current'
      ? source.events.flatMap((event): HomeUpcoming[] => {
          const start = Date.parse(event.allDay ? `${event.start}T00:00:00` : event.start)

          return Number.isFinite(start)
            ? [
                {
                  id: `calendar:${source.id}:${event.id}`,
                  source: 'calendar',
                  title: event.title,
                  start,
                  allDay: event.allDay,
                  owner: { kind: 'you' },
                  ownerKey: 'you',
                  event,
                },
              ]
            : []
        })
      : [],
  )

  return [...schedules, ...events].sort((a, b) => a.start - b.start)
}
