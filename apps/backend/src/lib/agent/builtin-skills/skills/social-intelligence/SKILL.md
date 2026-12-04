---
name: social-intelligence
description: "Scrape competitor posts, hooks, comments, and ad libraries to ground social strategy."
---

# Social Intelligence & Competitor Hook Radar

Never draft social media posts in a vacuum. Run this skill before planning a content calendar so every hook, format, and angle is grounded in what is actually winning in the business's niche right now.

## 1. Check Available Intelligence Rails

Call `GET /teams/$TEAM_ID/growth-tools/overview` (or `/status`):
- **`socialIntel: true`** -> Use the full ScrapeCreators pass-through proxy at `/teams/$TEAM_ID/growth-tools/social-intel/<endpoint>` (`GET`/`POST`, e.g. `/v2/instagram/user/posts?handle=...`) or the query alias `GET /teams/$TEAM_ID/growth-tools/social-intel?path=<endpoint>&<params>` (keys stay server-side).
- **`treg: true`** -> All Treg endpoints and tools (4,300+ tools across 140+ providers for lead/contact enrichment, brand/company lookup, SEO/SERP, ads, social, and web scraping) are available through the server-side proxy at `/teams/$TEAM_ID/growth-tools/treg/<endpoint>` (`GET`/`POST`/`PUT`/`PATCH`/`DELETE`; auth and billing are managed server-side) or via connected Treg MCP tools.
  - Search catalog by job: `GET /teams/$TEAM_ID/growth-tools/treg/catalog/search?q=<job>&limit=10`
  - Inspect parameters & pricing for a catalog tool: `GET /teams/$TEAM_ID/growth-tools/treg/catalog/endpoints/<endpoint_id>`
  - Run a catalog tool: `POST /teams/$TEAM_ID/growth-tools/treg/call/<endpoint_id>` with JSON arguments
  - Retrieve stored call result: `GET /teams/$TEAM_ID/growth-tools/treg/calls/<call_id>/result`
  - List team-registered tools: `GET /teams/$TEAM_ID/growth-tools/treg/tools`

Key `social-intel` endpoints:
- X/Twitter posts: `path=/v1/twitter/user/tweets&handle=<handle>`
- Instagram posts & reels: `path=/v2/instagram/user/posts&handle=<handle>`, `path=/v1/instagram/user/reels&handle=<handle>`
- TikTok videos & trending: `path=/v3/tiktok/profile/videos&handle=<handle>`, `path=/v1/tiktok/get-trending-feed&region=US`
- LinkedIn company posts: `path=/v1/linkedin/company/posts&url=<company_url>`
- YouTube videos & transcripts: `path=/v1/youtube/channel/videos&handle=<handle>`, `path=/v1/youtube/video/transcript&url=<url>`
- Meta / LinkedIn / Google Ad Libraries: `path=/v1/facebook/adLibrary/search/ads&query=<niche>`
- Comments mining (exact customer language): `path=/v2/instagram/post/comments&url=<url>`, `path=/v1/tiktok/video/comments&url=<url>`

## 2. Extract Winning Patterns (Not Generic Summaries)

For each competitor or niche leader (from `business-context.competitors`):
1. Identify the **top 20% outlier posts** by engagement rate, saves, comments, or share ratio.
2. Break down the **first 2 lines / first 3 seconds hook**, format (carousel, screenshot proof, contrarian take, founder demo, teardown thread), and why commenters reacted.
3. Mine comment sections for verbatim buyer objections, feature requests, and phrasing -> save durable customer language back via `PATCH /teams/$TEAM_ID/business-context` (deep-merges safely without overwriting existing Brand Kit fields).

## 3. Report Live Findings to the Social Command Center

Push the curated outlier posts straight into the **Winning Hooks & Competitor Radar** panel (`POST /teams/$TEAM_ID/dashboards/$DASHBOARD_ID/panels/$PANEL_ID/report`, `kind: "feed"`, `view: "cards"`) with real `metrics`, `tags`, `url`, and `provenance.sourceUrls`.
