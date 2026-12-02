# Product Marketing Context

**Document version:** v1
**Last updated:** 2026-12-01

## Product Overview

**One-liner:** Cerin is the business platform where AI agents continuously act across your products, teams, and tools — and only interrupt you for sign-off.
**What it does:** Unlike passive AI harnesses that wait for daily prompts, Cerin gives founders and teams always-on Bots running on their existing Claude Code, Codex, OpenCode, or Grok subscriptions. Bots coordinate in shared team chats and multi-bot rooms, track work on Team Boards, run recurring triggers and content pipelines, operate browsers and desktops via computer use, and surface only finished deliverables and high-leverage decisions on an at-a-glance Business Home (Morning Paper).
**Product category:** Autonomous business platform / multi-agent operations workspace.
**Product type:** Open-source (Apache-2.0) desktop, mobile (iOS/Android), cloud, and self-hosted platform.
**Business model:** Open-source self-hostable core + hosted Cerin Cloud (managed runtimes, cloud computers, team workspace); users bring their own Claude / ChatGPT / OpenCode / Grok subscriptions with no extra model markup.

## Target Audience

**Target companies:** Technical founders, indie multi-product studios, lean startups (1–50 people), and operator-led teams running multiple products, repos, social channels, and ops loops simultaneously.
**Decision-makers:** Founders, CEOs, CTOs, heads of growth/product/ops, and technical solo operators.
**Primary use case:** Offloading continuous day-to-day execution across products, marketing, social publishing, and operations to proactive agents while retaining tight human approval over external actions.
**Jobs to be done:**

- Keep multiple products, repos, content pipelines, and social channels moving continuously without spending every day prompting agents manually.
- Review finished drafts (social posts, videos, PRs, proposals) in one at-a-glance Business Home and approve or reject in one click.
- Codify institutional workflows (e.g., how to generate daily videos, how to post to X and Instagram via Composio, Grokbot, or browser profiles) once so every Bot on the team executes reliably.
- Pressure-test new product ideas, wedges, or pivots in an on-demand **Office Hours** idea session and immediately hand validated plans to acting Bots.
  **Use cases:**
- Autonomous daily content & social publishing (Codex/Grokbot video pipeline -> Board queue -> Morning Paper sign-off -> publish to X, Instagram, LinkedIn, TikTok).
- Proactive engineering & product delivery (Bots pick up Board items, open PRs, report verification evidence, coordinate with marketing Bots in group chats).
- At-a-glance Business Home monitoring (decisions waiting on you, real business dashboards, work in motion, computers/services, upcoming Bot schedules + Calendar).
- On-demand **Office Hours / Idea Session** (YC / Garry Tan-style interrogation) to validate a new business line or feature wedge and optionally spin up a Board + acting Bots.

## Personas

| Persona                              | Cares about                                                                         | Challenge                                                                                    | Value we promise                                                                                                |
| ------------------------------------ | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Multi-Product Founder / Solo CEO** | Shipping and marketing 2–5+ products without burning out on daily context-switching | Drowning in social posts, video pipelines, PR reviews, and ops; workflows live in their head | Agents run the recurring playbooks continuously and only surface finished drafts and decisions on Business Home |
| **Technical Team Lead / CTO**        | Shared visibility, security boundaries, zero wasted subscription spend              | Teammates run isolated local agents with duplicated tokens and invisible tool calls          | Shared live sessions, synced skills/connectors, BYO Claude/Codex subscriptions, explicit human approval gates   |
| **Growth / Marketing Operator**      | Consistent daily publishing, campaign velocity, creative testing                    | Brittle glue scripts and manual posting across X, Instagram, LinkedIn, and video tools       | Codified `content-pipeline` & `social-publish` playbooks with 1-click sign-off before anything goes live        |

## Problems & Pain Points

**Core problem:** Modern AI agent harnesses are passive — they wait for you to sit down and prompt them every day, trap workflows inside one person's head or laptop, and force founders to micromanage every handoff across products, marketing, and ops.
**Why alternatives fall short:**

- **Passive AI chat/coding harnesses** stop working the moment you close your laptop or stop prompting; they have no business operating layer, no shared team approval queue, and no cross-functional handoff.
- **Workflow automation glue (Zapier/Make/n8n)** breaks on ambiguous creative work, cannot use a browser or write/verify code, and requires brittle manual wiring for every step.
- **"One-click AI startup launchers"** are gimmicky toys that produce shallow demos with zero operational depth and Day-2 churn.
  **What it costs them:** Dropped marketing consistency, stalled side products, hours lost daily to manual prompting and copy-pasting between tools, and missed growth experiments.
  **Emotional tension:** Constant low-grade guilt and overwhelm from knowing _what_ needs to be built and posted across multiple businesses, without the bandwidth to push every lever manually every day.

## Competitive Landscape

**Direct:** xAI Grok Bot and single-player local agent harnesses (Claude Code CLI, Codex CLI, OpenCode standalone) — fall short because they are single-player, prompt-reactive, lack a shared Business Home / approval surface, and don't coordinate multi-bot teams across recurring business operations.
**Secondary:** Piecing together Slack + Notion + Linear + Zapier + local scripts — falls short because context is fragmented, human glue is still required at every step, and agents cannot seamlessly span code, browser profiles, connectors, and approvals.
**Indirect:** "AI business-in-a-box" generators and traditional agencies/VAs — generators produce low-trust slop; agencies are expensive, slow, and lose institutional context.

## Differentiation

**Key differentiators:**

- **Agents that act, not passive harnesses:** First-class `Autonomous` and `CEO` Bot modes with recurring work heartbeats, Team Boards, persistent `todos`, and scheduled Explore & Dream proposal cycles.
- **Business Home (Morning Paper):** One at-a-glance command surface showing waiting decisions with rich previews & 1-click sign-off, real business dashboards, work in motion, infrastructure health, and upcoming Bot schedules alongside your calendar.
- **Codified real-world execution playbooks:** Built-in skills (`social-publish`, `content-pipeline`, `ceo-factory`, `office-hours`) codify practical multi-path execution (Composio OAuth -> Grokbot bridge -> isolated browser profiles / computer use) instead of leaving how-to knowledge in the founder's head.
- **True multiplayer & BYO subscriptions:** Teammates and multiple Bots collaborate in the same live room, share synced skills and connectors, and run on the Claude Code / Codex / OpenCode / Grok accounts you already pay for.
- **Hard human-in-the-loop safety:** Background agents draft, build, verify, and dream autonomously, but never publish publicly, spend money, or run destructive actions without explicit human sign-off.
  **How we do it differently:** Launching a new business is treated as an optional **Office Hours / Idea Session** feature (high-candor YC-style wedge interrogation that can hand off straight to acting Bots), while the core platform focuses on _continuously operating real businesses_.
  **Why that's better:** Serious operators immediately trust a system built to take real daily execution off their plate — and every codified playbook, board, and approval compounds into durable operational leverage.
  **Why customers choose us:** They stop being the human router between five AI tools and start operating like a founder reviewing a morning briefing from a real team.

## Objections

| Objection                                                                                   | Response                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Is this just another gimmicky 'AI launches a startup for you' wrapper?"                    | No. Cerin is a business operations platform for real products and teams. Launching or scoping a new idea is an optional YC-style Office Hours feature — the core product is always-on agents executing your real engineering, content, and ops playbooks. |
| "I don't trust agents posting to my Twitter/Instagram or touching prod unsupervised."       | Neither do we. Autonomous Bots prepare verified drafts, branches, videos, and proposals in the background, then pause at an explicit approval card on Business Home with a full preview until you click Approve.                                          |
| "I already pay for Claude Code and ChatGPT/Codex — I don't want another marked-up AI bill." | Cerin runs on the Claude Code, Codex, OpenCode, or Grok subscriptions you already pay for, on a Cerin Cloud computer, your own server, or your Mac — and is open source (Apache-2.0).                                                                     |

**Anti-persona:** Get-rich-quick "passive income" seekers looking for a magic button that invents and runs a business with zero founder taste, discernment, or domain judgment.

## Switching Dynamics

**Push:** Drowning in daily manual prompting across multiple products; social/video pipelines stalling whenever the founder gets busy; single-player agents forgetting team context and losing work when the laptop closes.
**Pull:** Opening Morning Paper each day to see completed drafts, videos, PRs, and top dream proposals ready for 1-click sign-off — plus an Office Hours partner ready whenever a new idea strikes.
**Habit:** Muscle memory of opening terminal tabs / ChatGPT / Claude / X manually and keeping workflow steps in one's head.
**Anxiety:** Fear of agents going rogue publicly, setup complexity across connectors/browsers, or lock-in to another proprietary model bill.

## Customer Language

**How they describe the problem:**

- "I have all these products I need to make social media posts for, manage this, manage that — how do I stay on top of all these separate things?"
- "I don't want to be in the weeds prompting every day."
- "All that knowledge of how to post to Twitter or Instagram is stuck in my head."
  **How they describe us:**
- "A business platform where agents actually act, and only surface things that need my sign-off."
- "An autonomous company platform / software factory where I can move from the CEO to different teams, bots, group chats, and projects."
- "An at-a-glance homepage where my daily videos and posts are already drafted and ready to approve."
  **Words to use:** Business platform, agents that act, Business Home / Morning Paper, sign-off, discernment, playbooks, Boards, continuous work, Explore & Dream, Office Hours (for idea sessions), bring your own subscription.
  **Words to avoid:** "One-click AI startup generator", "launch a business in 60 seconds", "hands-off passive income", "AI wrapper", "chatbot", "agentic synergy", or any former product name.
  **Glossary:**
  | Term                              | Meaning                                                                                                                                                      |
  | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | **Bot**                           | A named, always-on agent with standing instructions, memory, avatar, and working style (`Standard`, `Coordinate`, `Autonomous`, or `CEO`).                   |
  | **Business Home (Morning Paper)** | The at-a-glance home view surfacing waiting decisions/sign-offs, live business dashboards, activity, work in motion, infrastructure, and upcoming schedules. |
  | **Decision / Sign-off**           | A structured `request_user_decision` card with preview context and 1-click options that gates external or high-stakes actions.                               |
  | **Board**                         | A shared Team Board (`cerin-boards`) tracking initiatives, content pipelines, and Explore & Dream proposals across bots and humans.                          |
  | **Office Hours**                  | An on-demand YC / Garry Tan-style idea session skill for stress-testing a new product, wedge, or pivot before handing off to acting Bots.                    |
  | **Explore & Dream**               | A low-frequency autonomous cycle where Bots propose 1–2 concrete experiments or improvements beyond the immediate backlog for founder greenlight.            |

## Brand Voice

**Tone:** Calm, sharp, operator-grade, high-discernment — never hypey or gimmicky.
**Style:** Direct, concrete, grounded in real workflows and observable facts ("Discernment for enterprise").
**Personality:** Capable, candid, restrained, proactive, trustworthy.

## Proof Points

**Metrics:** Open-source Apache-2.0 monorepo across Desktop (macOS/Windows/Linux), iOS, Android, Cloud, and self-hosted Docker Compose / Helm / Railway.
**Customers:** Technical founders, multi-product operators, and lean engineering/marketing teams.
**Testimonials:**

> "Run all these businesses autonomously and only surface things to me that need my sign-off." — Founder vision
> **Value themes:**
>
> | Theme                           | Proof                                                                                                                                                                                                                                                     |
> | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
> | **Agents that act**             | Built-in `Autonomous` & `CEO` Bot starters, recurring `triggers`, Team Boards (`cerin-boards`), multi-bot group chats, bundled computer use (`cua-driver`), and codified playbooks (`social-publish`, `content-pipeline`, `ceo-factory`, `office-hours`). |
> | **Discernment & human control** | Business Home (Morning Paper) surfaces real data (zero fabricated metrics) and rich approval previews before 1-click sign-off.                                                                                                                            |
> | **No double-paying for models** | Native ACP runtimes using your own Claude Code, Codex, OpenCode, or Grok accounts on Cerin Cloud or your own machine.                                                                                                                                     |

## Goals

**Business goal:** Establish Cerin as the default operating platform for founders and teams running real businesses with autonomous agents.
**Conversion action:** Download Cerin Desktop (or self-host), connect one existing subscription/workflow, and approve the first agent-prepared deliverable on Business Home.
**Current metrics:** Early launch / active development (`thenewbinary/cerin-platform`).

## Changelog

_Newest first. One line per revision: what changed and why._

- v1 (2026-12-01) — Initial context capturing Cerin's positioning as a business platform where agents act (not a one-shot business launcher), with Office Hours / Idea Session as an on-demand feature.
