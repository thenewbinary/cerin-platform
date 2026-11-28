# Business Home

The Home route now presents business dashboard charts, daily agent activity, current task states, infrastructure status, pending decisions, and upcoming work. The existing sidebar, bots, conversations, connectors, and Content Studio are unchanged. The unused list-filter row is hidden only on Home.

## Sources and behavior

- Business charts: existing authorized dashboards and their saved panel snapshots, using the selected 7- or 30-day range. Home reads snapshots; it does not execute arbitrary dashboard scripts. Failed reads, failed executions, obsolete script snapshots, and missing output are explicit. Snapshots older than an hour show their age.
- Daily agent activity: authenticated team-only `/business-home/activity`; exact local-day aggregation of transcript turn intervals. Both periods share the existing five-minute turn-read cache. A session counts once per day, including when it crosses midnight. The response includes the actual read time and whether the existing 2,000-session cap was reached. No titles, message text, or session IDs are returned.
- Tasks and decisions: existing session list, runtime state store, and Inbox. Quiet runtimes are labeled replied or idle, never inferred to be completed. Task links open existing conversations.
- Computers and services: current Hetzner server state and monitoring integrations. These bars represent current state, not invented uptime history. Failed providers are explicitly unknown.
- Up next: enabled, authorized, unexpired future cron triggers plus the signed-in member's Google Calendar primary-calendar events for the next seven days. Calendar reads are bounded to eight owned accounts and twenty events per account. Account limits and failures remain visible. Opening Home does not create schedules.
- Calendar authorization: team membership is required; credentials are queried by both authenticated user ID and team ID. Existing direct Google grants and Composio-managed grants are supported. Neither connector IDs nor owner IDs are accepted from the request. Provider tokens and raw error bodies never reach the renderer. Both Home endpoints reject conversation tokens.
- Read polling: once per minute while the app is focused; Inbox and sessions retain their existing polling. Refresh also invalidates the shared session and Inbox queries. Activity is reused for up to five minutes and displays its read timestamp.
- Briefing and Ask open the existing agent composer with a draft; they do not send a message automatically.

No Mercury, social, or revenue values are fabricated. Business dashboards appear as their real sources and panels are configured.

## Validation

- Backend and desktop TypeScript checks; desktop production build.
- Changed-file lint with no errors; import-cycle check.
- Backend Calendar ownership, normalization, expired-sign-in, provider-failure, and conversation-token isolation tests.
- Daily activity tests for range agreement, midnight overlap, deduplication, DST, and capped history.
- Desktop model tests for runtime states, stale/failed snapshots, and valid schedules; component tests for task navigation and Calendar failure UI.
- Live installed-app verification: five Hetzner servers, four tasks, one pending decision; Calendar successfully read with no upcoming events; period selection, source freshness, and existing task navigation.

## Deployment and rollback

The installed desktop update is backed up under `~/Library/Application Support/Cerin/patch-backups/business-home-20261128`. Restore its original `app.asar` and `app.asar.unpacked` with Cerin closed to roll back.

The backend image is built on `cerin-backend:20261128-model-auth-status` with only the Home route registration and read modules added. The original compose override is retained as `docker-compose.cerin.yml.bak-business-home-20261128`. Rollback selects the original image and recreates only the backend service, using the existing `.env.cerin` and three compose files. No database migration is involved.
