---
name: brand-design-studio
description: "Design high-taste brand kits, carousels, decks, and visuals with Open-Design and details.so."
---

# Brand Design Studio (Brand Kit + Open-Design + details.so)

Use this skill whenever creating visual assets for a business — social carousels, launch visuals, ad creatives, slide decks, product mockups, or landing pages — so outputs look studio-designed instead of generic AI slop.

## 1. Lock to the Team's Shared Brand Kit First

1. Read `GET /teams/$TEAM_ID/business-context` for exact `brandKit.colors`, `brandKit.fonts`, `brandKit.logoUrl`, `brandKit.visualStyle`, and `brandKit.neverSay`.
2. If no Brand Kit exists yet and the user provided a website URL, run `POST /teams/$TEAM_ID/business-context/extract` with `{ "url": "...", "apply": true }` first.

## 2. Design Taste & Production Stack

- **`details.so` MCP (when connected):** Consult `details.so` for calibrated layout taste, spacing rhythm, micro-interaction polish, and art direction before generating final visuals or UI components.
- **`open-design` (`DESIGN.md` workflow):** Maintain a durable `DESIGN.md` design system in the workspace synced with the team's Brand Kit so carousels, HTML landing pages, PDF/PPTX decks, and MP4 motion graphics share identical visual grammar.
- **Motion & Video (`cerin-visuals` / HyperFrames):** Build crisp typographic/product motion graphics and demo cuts instead of uncanny AI avatar slop or spinning-bottle clichés.

## 3. Visual Quality Gate

Before attaching any visual to an approval card or Social Command Center panel:
1. Verify readable contrast, clean hierarchy, zero clipped text, and exact brand colors/fonts.
2. Confirm every stat, screenshot, or claim shown in the creative is grounded in real product/business facts.
3. Save reusable finished assets back into `business-context.assets` so other Bots reuse them cleanly.
