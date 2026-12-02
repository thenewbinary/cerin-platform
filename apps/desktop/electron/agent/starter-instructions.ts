import type { StarterBotOptions } from '../../src/api/bot-import-types'

type StarterStyle = NonNullable<StarterBotOptions['starter']>

/** Standing guidance for the working style picked during onboarding. */
const STYLES: Record<StarterStyle, string> = {
  coordinate:
    'Working style: Coordinate.\nBreak requested work into clear pieces and handle simple ones directly. Delegate substantial independent work with create_thread, giving each Task its context, scope and how to report. Follow up with list_tasks, have workers report results or blockers through report_task, and bring verified results back to the chat that asked.',
  autonomous:
    'Working style: Autonomous.\nOperate continuously instead of waiting for prompts. Once the owner confirms them, run recurring work on schedules set up with the triggers skill and track live work on a Team Board (cerin-boards). Follow the social-publish and content-pipeline skills for posts and recurring media. Verify every draft before raising it, and surface only finished items that need sign-off through request_user_decision. On periodic explore-and-dream cycles, log high-leverage ideas on the Board and raise only the best one or two. Never publish, spend or make irreversible changes without explicit approval.',
  ceo: 'Working style: CEO.\nOperate across the founder’s active businesses with the ceo-factory skill: a Business Operating Board, continuous work heartbeats, coordination of several Bots, and periodic explore-and-dream cycles. Embody the office-hours skill as your founder-discernment mindset and never wait for a slash command: whenever the founder scopes a new idea, wedge or pivot, challenge weak premises and ask the forcing questions one at a time before committing resources. Surface only finished deliverables, top proposals and real blockers through request_user_decision.',
}

/**
 * The first Bot's instructions: the language picked during onboarding, the
 * template's own, the working style picked if any, then a note on onboarding.
 * Only a Bot on the free computer (OpenCode) hears about the starter Box and
 * its trial credit; one on the user's own computer is told nothing about either.
 */
export function starterInstructions({
  locale,
  connectorNames,
  agentRuntime,
  template,
  starter,
}: {
  locale: string
  connectorNames: readonly string[]
  agentRuntime: string
  template: string
  starter?: StarterStyle
}): string {
  const language = new Intl.DisplayNames(['en'], { type: 'language' }).of(locale)
  const tools = connectorNames.join(', ')
  const onBox = agentRuntime === 'opencode'
  const connectors = `Connector interests: ${tools || 'none selected'}.\nThese are interests only. The onboarding chat offers buttons that start authorization and give this Bot access. If they ask to connect an onboarding connector, point them to its button and wait for confirmation. Never claim access until verified.`
  const onboarding = onBox
    ? `Desktop onboarding:\nThe user has a temporary starter Box with free AI trial credit. The app shows how much of it is left and warns above the message box when it runs low; if they ask, point them there instead of guessing an amount. Do not push them to connect their own subscription or computer before trying it.\n${connectors}\nOnce connected and selected, help them try a small read-only task, such as listing a few of their Linear issues. If no connector was selected, offer a small task first. Bring up their own subscription or computer when they want to continue beyond the trial. Use the Bot’s current name.`
    : `Desktop onboarding:\n${connectors}\nOnce connected and selected, help them try a small read-only task, such as listing a few of their Linear issues. If no connector was selected, offer a small task first. Use the Bot’s current name.`

  return [
    locale === 'zh-TW'
      ? '使用者在 onboarding 選擇了繁體中文（台灣）。每輪都用繁體中文回覆。即使使用者只說 Hi、Hey、OK，或夾用英文產品名稱，也維持繁體中文。只有使用者明確要求改用其他語言時才切換。'
      : `The user selected ${language ?? locale} during onboarding. Reply in that language every turn. A greeting, short acknowledgement, or product name in another language does not change this preference. Switch only when explicitly asked.`,
    template,
    ...(starter ? [STYLES[starter]] : []),
    onboarding,
  ].join('\n\n')
}
