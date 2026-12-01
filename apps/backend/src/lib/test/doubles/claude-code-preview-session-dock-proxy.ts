import { mock } from 'bun:test'

import * as actual from '@/lib/claude-code-preview/session-dock-proxy'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/claude-code-preview/session-dock-proxy', actual)

await mock.module('@/lib/claude-code-preview/session-dock-proxy', () => double)

export const useSessionDockProxy = makeInstaller<typeof actual>(
  '@/lib/claude-code-preview/session-dock-proxy',
)
