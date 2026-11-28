import { businessHomeRoutes } from '@/routes/business-home'
import { homeLayoutRoutes } from '@/routes/home-layout'
import { sidebarFavoritesRoutes } from '@/routes/sidebar-favorites'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

export function registerHomeRoutes(team: Hono<{ Variables: TeamAuthVariables }>) {
  team.route('/favorites', sidebarFavoritesRoutes)
  team.route('/home-layout', homeLayoutRoutes)
  team.route('/business-home', businessHomeRoutes)
}
