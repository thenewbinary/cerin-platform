import { existsSync, readFileSync } from 'node:fs'

import { describe, expect, test } from 'bun:test'
import { parse } from 'yaml'

import { BOT_STARTERS, botStarterInstructions } from './bot-starters'

const SKILLS_DIR = new URL('./builtin-skills/skills/', import.meta.url)

describe('bot starters and codified factory playbooks', () => {
  test('supports coordinate, autonomous, and ceo starter modes with distinct standing guidance', () => {
    expect(BOT_STARTERS).toEqual(['coordinate', 'autonomous', 'ceo'])

    const standard = botStarterInstructions()
    const coordinate = botStarterInstructions('coordinate')
    const autonomous = botStarterInstructions('autonomous')
    const ceo = botStarterInstructions('ceo')

    expect(standard).toContain('update_self')
    expect(coordinate).toContain('create_thread')
    expect(autonomous).toContain('cerin-boards')
    expect(autonomous).toContain('social-publish')
    expect(autonomous).toContain('explore-and-dream')
    expect(ceo).toContain('ceo-factory')
    expect(ceo).toContain('office-hours')
    expect(ceo).toContain('Business Operating Board')
    expect(ceo).toContain('content-pipeline')
    expect(ceo).toContain('create_thread')
  })

  test('ships social-publish, content-pipeline, ceo-factory, and office-hours built-in skills within 100-char descriptions', () => {
    const requiredSkills = [
      {
        name: 'social-publish',
        mustContain: ['Composio', 'Grokbot', 'browser profile', 'request_user_decision'],
      },
      {
        name: 'content-pipeline',
        mustContain: ['cerin-boards', 'triggers', 'ready_for_review', 'social-publish'],
      },
      {
        name: 'ceo-factory',
        mustContain: [
          'Business Operating Board',
          'Work Heartbeat',
          'Explore & Dream',
          'office-hours',
          'request_user_decision',
        ],
      },
      {
        name: 'office-hours',
        mustContain: [
          'garrytan',
          'Phase 2A: Startup Mode',
          'Phase 2B: Builder Mode',
          'Phase 3: Premise Challenge',
          'Phase 4: Alternatives Generation',
          'request_user_decision',
        ],
      },
    ]

    for (const skill of requiredSkills) {
      const path = new URL(`${skill.name}/SKILL.md`, SKILLS_DIR)

      expect(existsSync(path)).toBe(true)
      const content = readFileSync(path, 'utf8')
      const frontMatter = content.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? ''
      const meta = parse(frontMatter) as { name: string; description: string }

      expect(meta.name).toBe(skill.name)
      expect(meta.description.length).toBeLessThanOrEqual(100)
      for (const token of skill.mustContain) {
        expect(content).toContain(token)
      }
    }

    for (const section of [
      'GSTACK-LICENSE.txt',
      'sections/phase-2a-startup-diagnostic.md',
      'sections/phase-2b-builder-brainstorm.md',
      'sections/phase-2c-pivot-discovery.md',
      'sections/landscape.md',
      'sections/design-and-handoff.md',
    ]) {
      expect(existsSync(new URL(`office-hours/${section}`, SKILLS_DIR))).toBe(true)
    }
  })
})
