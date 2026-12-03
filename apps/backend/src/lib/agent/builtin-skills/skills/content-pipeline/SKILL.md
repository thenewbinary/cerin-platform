---
name: content-pipeline
description: "Run the 5-stage anti-slop social content engine from niche research to performance feedback."
---

# Real AI Social Media Engine (5-Stage Closed Loop)

Run this playbook to operate a repeatable, high-signal organic social engine across any social platform (Instagram, TikTok, X, LinkedIn, YouTube, Threads, Bluesky, Substack, Reddit, Pinterest, etc.). Every post is grounded in live niche intelligence, Shared Brand Kit rules, and real performance data.

## Stage 1 — Load Shared Business Context & Niche Intelligence

1. Read `GET /teams/$TEAM_ID/business-context` (or bootstrap a brand-new site in one call via `POST /teams/$TEAM_ID/business-context/bootstrap`). Use `PATCH /teams/$TEAM_ID/business-context` for partial updates so nested Brand Kit fields are deep-merged safely.
2. Check available rails via `GET /teams/$TEAM_ID/growth-tools/overview` or `/status`.
3. Run `social-intelligence` (`GET /teams/$TEAM_ID/growth-tools/social-intel` and full Treg proxy `/teams/$TEAM_ID/growth-tools/treg/*`) on top niche accounts and competitors to extract real outlier hooks, winning formats, and verbatim buyer comments.

## Stage 2 — Anti-Slop Copy Gate (Platform-Native Formats)

Write natively for each platform — never cross-post identical walls of text:
- **X / Threads / Bluesky**: Sharp 1-2 line hooks, specific numbers/proof, contrarian lessons, crisp threads.
- **Instagram**: High-save breakdown carousels (hook slide -> concrete steps -> clear CTA), Stories, or tight Reels scripts.
- **TikTok / YouTube Shorts**: Photo slideshows or 20–45s spoken hooks anchored in a real problem/demo.
- **LinkedIn / Substack**: Concrete founder build logs, teardown stories, newsletters, zero cringe broetry.

**Hard Anti-Slop Rules before any draft leaves Stage 2:**
- Zero phrases from `brandKit.neverSay` (no *"In today's fast-paced world"*, *"Game-changer"*, *"Delve into"*, *"Unlock your potential"*, *"Seamless"*).
- No em-dash spam, no inflated hype adjectives, no generic rhetorical triads. Every post must contain at least one concrete detail, number, customer quote, or product truth.

## Stage 3 — Brand-Locked Creative Production

Use `brand-design-studio` (Brand Kit colors, fonts, `logoUrl`, and `assets` + `open-design` `DESIGN.md` + `details.so` MCP when available + `cerin-visuals` / HyperFrames) to generate carousels, product stills, charts, or motion graphics locked to the team's exact palette and typography. Verify every rendered file exists and is visually clean.

## Stage 4 — Social Posts Store, Founder Sign-Off & Browser Publishing

1. Ensure the team has a **Social Command Center** Custom Page (`POST /teams/$TEAM_ID/dashboards/templates/social-command-center` if missing), and when the team tracks content tasks on a board, keep `cerin-boards` synced with item status `ready_for_review` until signed off.
2. Store every drafted post in the team's social posts API (`POST /teams/$TEAM_ID/social/posts` with open `channel`, `format`, `title`, `body`, `mediaUrl` / `mediaUrls[]`, `assetPaths[]`, `scheduledAt`, `status: "pending_approval"`). Saving a post automatically syncs the Social Command Center **Content Calendar** and **Best Performing Videos** panels.
3. Push live intelligence and triage updates into the other Social Command Center panels (`POST /teams/$TEAM_ID/dashboards/$DASHBOARD_ID/panels/$PANEL_ID/report`):
   - **Weekly Strategy & KPI Brief** (`brief`)
   - **Connected Channels & Sources** (`status_list`)
   - **Comments, Mentions & DMs Triage** (`feed`, `view: "list"`)
   - **Winning Hooks & Competitor Radar** (`feed`, `view: "cards"`)
   - Any additional **Analytics** panels (`chart`, `table`, `scalar`) — Social Studio renders them cleanly in its Analytics tab without leaving Studio mode.
4. **Never publish before explicit human sign-off** (either the founder clicks **Approve & schedule** in Desktop or approves via `request_user_decision`). Once a post is human-approved (`scheduled`), execute via the `social-publish` skill (signed-in browser profile / computer-use on Instagram Web, TikTok, X, LinkedIn, or a connected channel), then call `PATCH /teams/$TEAM_ID/social/posts/$POST_ID` with `{ "status": "published", "externalUrl": "<live_url>" }` so the calendar flips to Published automatically.

## Stage 5 — Weekly Closed-Loop Performance Learning

Every week (scheduled via the `triggers` skill):
1. Pull real impressions, saves, shares, replies, and profile clicks for published posts and update each post via `PATCH /teams/$TEAM_ID/social/posts/$POST_ID` (`metrics`, `outlierMultiplier`) so **Best Performing Videos** ranks winners automatically.
2. Push updated analytics charts and the **Weekly Strategy & KPI Brief** (with real source citation counts) to the Social Command Center.
3. Explicitly double down on the top 2 winning hooks/formats and drop the bottom format in next week's calendar.
