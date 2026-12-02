---
name: content-pipeline
description: "Run recurring daily video and social content pipelines from ideation to founder sign-off."
---

# Content & Video Factory Pipeline

Use this playbook to run a repeatable, proactive content and video production pipeline for a business so finished assets are already prepared and waiting for one-click founder sign-off on Business Home.

## 1. Pipeline State on Cerin Boards

Maintain a **Content Calendar** board using the `cerin-boards` skill so every Bot and the founder see the same live queue. Each item carries JSON data with:

- `business`: product or brand name
- `title`: short hook or post title
- `platforms`: array such as `["x", "instagram"]`
- `status`: `idea` | `producing` | `ready_for_review` | `approved` | `published` | `skipped`
- `caption`: draft copy tailored per platform
- `assetPath`: workspace path to the rendered video/image (if applicable)
- `scheduledFor`: target date/time
- `publishedUrls`: map of platform to live URL once posted

## 2. Daily Producer Loop (Triggered Automatically)

When woken by a recurring Trigger (configured with the `triggers` skill) or asked to produce today's batch:

1. Read the Content Calendar board (`cerin-boards`) and check what is already `ready_for_review` or `published` today — never duplicate today's slot.
2. Pick the highest-priority `idea` (or generate a fresh on-brand concept grounded in recent product releases, commits, analytics, or trends if the queue is empty).
3. Move the item to `producing` and run the business's asset pipeline (for example local Codex/video generation scripts, Remotion/HyperFrames renders, or screenshot captures).
4. Verify the output before asking for review: confirm the file exists, is non-empty, has the expected format/dimensions/duration, and matches the brand's tone.
5. Update the board item to `ready_for_review` with the verified `assetPath` and final `caption`.
6. Surface **one crisp sign-off card** using `request_user_decision` (`category: 'approval'`) with:
   - `question`: e.g. `"Today's video for <Business> is ready — post to X & Instagram?"`
   - `body`: caption preview, `assetPath`, target platforms, and publish path (`social-publish` routing)
   - `options`: `["Approve & post", "Edit caption", "Regenerate", "Skip"]`

## 3. After Founder Decision

- **Approve & post:** Follow the `social-publish` skill immediately, update the board item to `published` with live URLs, and log a brief confirmation.
- **Edit caption / Regenerate:** Apply the founder's feedback, update the board item, and re-submit the sign-off card.
- **Skip:** Mark the board item `skipped` and record any preference learned into memory so future drafts improve automatically.
