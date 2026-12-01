import { mock } from 'bun:test'

import * as actual from '@/lib/claude-code-preview/session-browser-tabs'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/claude-code-preview/session-browser-tabs', actual)

await mock.module('@/lib/claude-code-preview/session-browser-tabs', () => double)

export const useSessionBrowserTabs = makeInstaller<typeof actual>(
  '@/lib/claude-code-preview/session-browser-tabs',
)
