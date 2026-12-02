import * as atlas from '../atlas'

import type { BusinessContextInput } from '../../src/types/business-context'

export const businessContextChannels = {
  'atlas:getBusinessContext': (_e: unknown, teamId: string) => atlas.getBusinessContext(teamId),
  'atlas:saveBusinessContext': (_e: unknown, teamId: string, input: BusinessContextInput) =>
    atlas.saveBusinessContext(teamId, input),
  'atlas:extractBusinessContext': (_e: unknown, teamId: string, url: string, apply: boolean) =>
    atlas.extractBusinessContext(teamId, url, apply),
}
