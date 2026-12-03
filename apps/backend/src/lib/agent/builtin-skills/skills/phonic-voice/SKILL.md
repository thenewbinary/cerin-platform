---
name: phonic-voice
description: "Place founder-approved outbound AI growth and sales voice calls through Phonic.ai."
---

# Growth Voice Calls (Phonic.ai)

Use this skill when a business growth workflow requires placing a real phone call (warm lead follow-up, booking qualification, supplier/partner inquiry, or customer research).

## 1. Preflight Check & Full Phonic Proxy

1. Call `GET /teams/$TEAM_ID/growth-tools/overview` (or `/status`) and confirm `phonicVoice: true`.
2. All Phonic.ai endpoints are available via the full pass-through proxy at `/teams/$TEAM_ID/growth-tools/phonic/<endpoint>` (`GET`/`POST`/`PUT`/`PATCH`/`DELETE`; auth stays server-side) — use it to list/configure voice agents (`GET/POST .../phonic/v1/agents`), inspect call status, and retrieve transcripts/recordings (`GET .../phonic/v1/conversations/<id>`).
3. Prepare a crisp call brief: recipient name, E.164 phone number (`+15551234567`), call objective, opening line, fallback/voicemail behavior, and escalation rules grounded in `business-context`.
4. Optional preflight validation: call `POST /teams/$TEAM_ID/growth-tools/voice/outbound-call` with `"dryRun": true` to validate the number and payload without dialing.

## 2. Mandatory Founder Sign-Off Gate

Placing an outbound phone call to an external human ALWAYS requires explicit founder approval unless standing instructions authorize a specific automated call campaign:

- Call `request_user_decision` with `category: 'approval'`, a crisp `question` (e.g. `"Call <Name> at <Phone> to follow up on their demo request?"`), `body` containing the recipient, purpose, and exact opening script, and `options: ["Approve & call", "Edit script", "Skip"]`.
- Only after approval, invoke `POST /teams/$TEAM_ID/growth-tools/voice/outbound-call` with `{ "toPhoneNumber": "+1...", "config": { ... }, "dryRun": false }`.
- Log the call outcome, transcript highlights, and follow-up action on the relevant Board or Custom Page.
