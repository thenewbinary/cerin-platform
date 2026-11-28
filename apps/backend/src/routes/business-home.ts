import { Hono } from 'hono'
import { z } from 'zod'

import { isTimeZone } from '@/lib/agent/agent-stats-time'
import { readHomeActivity } from '@/lib/business-home/activity'
import { readHomeCalendar } from '@/lib/business-home/calendar'
import { zv } from '@/lib/validate'


import type { TeamAuthVariables } from '@/middleware/auth'

/** Mounted behind team membership and the conversation-token API allowlist. */
export const businessHomeRoutes = new Hono<{ Variables: TeamAuthVariables }>()
businessHomeRoutes.get('/calendar', async (c) => {
  c.header('Cache-Control', 'no-store')

  return c.json(await readHomeCalendar(c.get('teamId'), c.get('userId')))
})

businessHomeRoutes.get(
  '/activity',
  zv(
    'query',
    z.object({ range: z.enum(['7d', '30d']), timeZone: z.string().max(100).refine(isTimeZone) }),
  ),
  async (c) => {
    c.header('Cache-Control', 'no-store')
    const { range, timeZone } = c.req.valid('query')

    return c.json(await readHomeActivity(c.get('teamId'), range, timeZone))
  },
)
