// What a feed's buttons ask the Bot. Prompts stay in English, like the
// dashboard's other prompts; each names the item so the Bot acts on that one.

import { formatDuration } from './calendarModel.ts'
import { metricEntries, platformLabel } from './outputFormat.ts'

import type { DashboardFeedItem, DashboardStatusListItem } from '../schema'

function describe(item: DashboardFeedItem): string {
  const duration = formatDuration(item.durationSec)
  const where = [platformLabel(item.channel), item.format].filter(Boolean).join(' ')
  const facts = [
    item.author && `by ${item.author}`,
    item.scheduledAt && `scheduled for ${item.scheduledAt}`,
    duration && `${duration} long`,
    item.slideCount !== undefined && `${String(item.slideCount)} slides`,
    ...metricEntries(item.metrics).map((m) => `${m.value} ${m.label}`),
    item.outlierMultiplier !== undefined &&
      `${String(item.outlierMultiplier)}x the channel average`,
    item.url && `source ${item.url}`,
    `item ID "${item.id}"`,
  ].filter(Boolean)

  const subject = where ? `the ${where} ` : ''

  return `${subject}"${item.title}" (${facts.join(', ')})`
}

export function approvePrompt(item: DashboardFeedItem): string {
  return `I approve ${describe(item)}. Schedule it as planned and report it back as scheduled once that succeeds.`
}

export function publishPrompt(item: DashboardFeedItem): string {
  return `This post is approved: ${describe(item)}. Publish it now using your browser or computer, then mark it as published with the live URL.`
}

/** Opened in the composer unsent, so the person says what to change. */
export function editPrompt(item: DashboardFeedItem): string {
  return `Revise ${describe(item)}. What to change: `
}

/** Opened in the composer unsent, so the person says what the post is. */
export function quickAddPrompt(day: Date): string {
  const date = day.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })

  return `Draft a new post for ${date} and add it to the content calendar for sign-off. The post: `
}

export function remixHookPrompt(item: DashboardFeedItem): string {
  return `This post outperformed: ${describe(item)}. Remix its hook and structure into a new draft for next week's content calendar, linked to this source, and leave it for sign-off.`
}

export function draftReplyPrompt(item: DashboardFeedItem): string {
  const context = item.summary ? `. Context: ${item.summary}` : ''

  return `Draft a reply to ${describe(item)}${context}. Use our brand voice and leave the reply for my review; do not send it.`
}

export function stealStructurePrompt(item: DashboardFeedItem): string {
  return `Break down why this competitor post works: ${describe(item)}. Then draft a post for us that borrows its structure, not its words, and add it to the content calendar for sign-off.`
}

/** For a connected account that is failing or needs attention. */
export function fixChannelPrompt(item: DashboardStatusListItem): string {
  const state = item.status === 'error' ? 'is failing' : 'needs attention'
  const detail = item.sublabel ? `: ${item.sublabel}` : ''

  return `The connection "${item.label}" (item ID "${item.id}") ${state}${detail}. Find out why and fix it, or tell me exactly what you need from me to reconnect it.`
}
