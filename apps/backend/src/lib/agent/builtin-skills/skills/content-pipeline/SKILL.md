---
name: content-pipeline
description: "Run the 5-stage anti-slop social content engine from niche research to performance feedback."
---

# Real AI Social Media Engine (5-Stage Closed Loop)

Run this playbook to operate a repeatable, high-signal organic social engine across X, Instagram, TikTok, LinkedIn, and YouTube. Unlike generic AI video-slop tools, every piece is grounded in live niche intelligence, brand voice, and real performance data.

## Stage 1 — Load Shared Business Context & Niche Intelligence

1. Read `GET /teams/$TEAM_ID/business-context` (`companyName`, `icp`, `products`, `brandKit.toneOfVoice`, `brandKit.doSay`, `brandKit.neverSay`, `competitors`).
2. Run `social-intelligence` (`GET /teams/$TEAM_ID/growth-tools/social-intel` or Treg) on top niche accounts and competitors to extract real outlier hooks, winning formats, and verbatim buyer comments.

## Stage 2 — Anti-Slop Copy Gate (Platform-Native Formats)

Write natively for each platform — never cross-post identical walls of text:
- **X**: Sharp 1-2 line hooks, specific numbers/proof, contrarian lessons, crisp threads.
- **Instagram**: High-save breakdown carousels (hook slide -> concrete steps -> clear CTA) or tight Reels scripts.
- **TikTok**: Photo slideshows or 20–45s spoken hooks anchored in a real problem/demo.
- **LinkedIn**: Concrete founder build logs, teardown stories, zero cringe broetry.

**Hard Anti-Slop Rules before any draft leaves Stage 2:**
- Zero phrases from `brandKit.neverSay` (no *"In today's fast-paced world"*, *"Game-changer"*, *"Delve into"*, *"Unlock your potential"*, *"Seamless"*).
- No em-dash spam, no inflated hype adjectives, no generic rhetorical triads. Every post must contain at least one concrete detail, number, customer quote, or product truth.

## Stage 3 — Brand-Locked Creative Production

Use `brand-design-studio` (Brand Kit + `open-design` `DESIGN.md` + `details.so` MCP when available + `cerin-visuals` / HyperFrames) to generate carousels, product stills, charts, or motion graphics locked to the team's exact palette and typography. Verify every rendered file exists and is visually clean.

## Stage 4 — Social Command Center Reporting & 1-Click Founder Sign-Off

1. Ensure the team has a **Social Command Center** Custom Page (`POST /teams/$TEAM_ID/dashboards/templates/social-command-center` if missing) and keep the **Content Calendar** board synced (`cerin-boards`) with item status `ready_for_review` until signed off.
2. Push live updates into the Custom Page panels (`POST /teams/$TEAM_ID/dashboards/$DASHBOARD_ID/panels/$PANEL_ID/report`):
   - **Upcoming Posts & Content Calendar** (`feed`, `view: "calendar"`)
   - **Connected Social Sources** (`status_list`)
   - **Comments, Mentions & DMs Triage** (`feed`, `view: "list"`)
   - **Winning Hooks & Competitor Radar** (`feed`, `view: "cards"`)
3. Surface one crisp `request_user_decision` (`category: 'approval'`) card with final copy, asset path, target accounts, and publish path (`options: ["Approve & post", "Edit caption", "Regenerate", "Skip"]`). On approval, execute via `social-publish` and record live URLs.

## Stage 5 — Weekly Closed-Loop Performance Learning

Every week (scheduled via the `triggers` skill):
1. Pull real impressions, saves, shares, replies, and profile clicks for published posts and mine high-intent comments/DMs.
2. Push the chart (`Engagement & Reach Performance`) and executive summary (`Weekly Strategy & Performance Brief` with source citation counts) to the Social Command Center.
3. Explicitly double down on the top 2 winning hooks/formats and drop the bottom format in next week's calendar.
