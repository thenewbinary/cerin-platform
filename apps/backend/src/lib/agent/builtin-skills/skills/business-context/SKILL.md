---
name: business-context
description: Read, extract from a website URL, or update the team's Shared Business Context & Brand Kit (overview, ICP, brand colors/fonts, voice, anti-slop rules, products, social handles, competitors, assets).
---

# Shared Business Context & Brand Kit

Every Bot in Cerin automatically receives a summary of the team's Shared Business Context in its system prompt. Use this skill whenever you need the full structured record, want to bootstrap a team's Brand Kit from their website URL, or learn new facts about products, ICP, brand voice, or competitors that every other Bot should know.

## API Endpoints (via `cerin-api` helper)

- **Read current context**: `GET /teams/$TEAM_ID/business-context`
- **Update context**: `PUT /teams/$TEAM_ID/business-context`
- **Auto-extract from website URL**: `POST /teams/$TEAM_ID/business-context/extract`
  - Body: `{ "url": "https://example.com", "apply": true }`
  - Extracts company name, tagline, overview, brand colors, fonts, logo, products, and social handles safely server-side. When `apply: true`, merges into existing fields without overwriting hand-edited ICP, competitors, or voice rules.

## Rules

1. Always consult `brandKit.toneOfVoice`, `brandKit.doSay`, and `brandKit.neverSay` before writing marketing copy, social posts, emails, or landing pages.
2. When the founder mentions a new product, price change, competitor, or voice preference, persist it via `PUT /teams/$TEAM_ID/business-context` so every other Bot (Marketing, CEO, Support, Builder) stays aligned.
3. Never overwrite existing fields with empty values — read first, merge your additions, then `PUT`.
