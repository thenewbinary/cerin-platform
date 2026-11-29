import { cjk } from '@streamdown/cjk'
import { createCodePlugin } from '@streamdown/code'
import { math } from '@streamdown/math'
import { mermaid } from '@streamdown/mermaid'

import { OPENUI_FENCE_LANGUAGE } from './visual/openuiCatalog'
import { OpenUIFence } from './visual/OpenUIFence'

const code = createCodePlugin({ themes: ['github-light', 'night-owl'] })

/**
 * Streamdown plugins for chat Markdown. cjk ends an autolink at CJK
 * punctuation; without it `https://…/ec2，然後` swallows the rest of the
 * sentence into the href.
 */
export const MESSAGE_PLUGINS = { code, cjk, math, mermaid }

/** The same, plus a bot reply's one ```openui-lang block rendered as an inline visual. */
export const VISUAL_MESSAGE_PLUGINS = {
  ...MESSAGE_PLUGINS,
  renderers: [{ language: OPENUI_FENCE_LANGUAGE, component: OpenUIFence }],
}
