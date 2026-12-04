import { Hono } from 'hono'

import { publicWebUrl } from '@/lib/public-urls'

/*
 * Public landing page behind the "Accept invitation" button in team
 * invitation emails. Invitation emails used to link straight to the website,
 * which stranded users who already had the desktop app installed. This page
 * closes both halves of the flow:
 *
 *  - App installed: the page immediately fires the `cerin://open` deep link,
 *    so the desktop app comes to the front. The app refreshes pending
 *    invitations on window focus and pops its invitation flow (onboarding
 *    pick screen for new accounts, the takeover modal for signed-in users);
 *    no invitation token needs to travel through the link; invitations are
 *    keyed to the invitee's email server-side.
 *  - App not installed: the deep link silently no-ops and the visible
 *    download button takes over. After installing and signing in with the
 *    invited address, the invitation is the first thing the app shows.
 *
 * No auth and no invitation id: the page only ever reveals what the sender
 * already put in the email (the team name, passed back as a query param for
 * display), so there is nothing to leak.
 */

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

const OPEN_APP_URL = 'cerin://open'
const DOWNLOAD_URL = 'https://cerin.ai/download'

// Cerin's monochrome tokens, shared with desktop-callback-page: ink canvas,
// lifted sheet, hairline controls, and an ink primary action.
const PAGE_STYLE = `<style>
  :root{color-scheme:dark light;--canvas:#0E0E10;--sheet:#171719;--sunken:#262629;--line:#343439;--focus:#A2A5AF;--text:#F7F7F8;--text-2:#C5C7CE;--text-3:#A2A5AF;--action:#F7F7F8;--action-ink:#0E0E10;--action-hover:#FFFFFF;--shadow:0 1px 0 rgba(255,255,255,.04) inset,0 24px 48px -24px rgba(0,0,0,.6)}
  @media (prefers-color-scheme:light){:root{--canvas:#F7F7F8;--sheet:#FFFFFF;--sunken:#F0F0F2;--line:#E3E2E5;--focus:#4D5564;--text:#0E0E10;--text-2:#4D5564;--text-3:#626773;--action:#0E0E10;--action-ink:#FFFFFF;--action-hover:#26262A;--shadow:0 1px 2px rgba(14,14,16,.04),0 16px 40px -20px rgba(14,14,16,.18)}}
  *{box-sizing:border-box}
  html,body{height:100%}
  body{margin:0;display:flex;align-items:center;justify-content:center;padding:24px 16px;min-height:100vh;background:var(--canvas);color:var(--text);font:14px/1.5 Inter,Geist,ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
  .card{width:400px;max-width:100%;padding:32px;background:var(--sheet);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow);text-align:center}
  .mark{display:block;width:40px;height:40px;margin:0 auto 20px;color:var(--text)}
  .eyebrow{margin:0 0 8px;color:var(--text-3);font-size:12.5px;font-weight:500}
  h1{margin:0 0 8px;font-size:20px;font-weight:600;line-height:1.25;letter-spacing:-.02em;text-wrap:balance;overflow-wrap:anywhere}
  h1 b{font-weight:600}
  p.sub{margin:0 0 24px;color:var(--text-2);font-size:14px;line-height:1.55;text-wrap:pretty}
  .steps{margin:0 0 24px;padding:0;list-style:none;border:1px solid var(--line);border-radius:12px;background:var(--sunken);text-align:left;counter-reset:step}
  .steps li{display:flex;gap:12px;padding:12px 14px;color:var(--text-2);font-size:13.5px;line-height:1.45;counter-increment:step}
  .steps li+li{border-top:1px solid var(--line)}
  .steps li::before{content:counter(step);flex:none;display:flex;align-items:center;justify-content:center;width:20px;height:20px;border:1px solid var(--line);border-radius:999px;background:var(--sheet);color:var(--text);font-size:11.5px;font-weight:600}
  .btn{display:flex;align-items:center;justify-content:center;width:100%;height:40px;padding:0 18px;border:1px solid transparent;border-radius:10px;background:var(--action);color:var(--action-ink);font:inherit;font-weight:500;letter-spacing:-.005em;text-decoration:none;cursor:pointer;transition:background-color .15s ease,border-color .15s ease,transform .1s ease}
  .btn:hover{background:var(--action-hover)}
  .btn:active{transform:scale(.985)}
  .btn:focus-visible{outline:2px solid var(--focus);outline-offset:3px}
  .btn.secondary{margin-top:10px;background:transparent;border-color:var(--line);color:var(--text)}
  .btn.secondary:hover{background:var(--sunken)}
  .note{margin:16px 0 0;color:var(--text-3);font-size:12.5px;line-height:1.5}
</style>`

// The Cerin mark from apps/desktop/public/logo-dark-bg.svg, filled with
// currentColor so it follows the page's light or dark ink.
const BRAND_MARK = `<svg class="mark" viewBox="12 12 104 104" aria-hidden="true" focusable="false"><path fill="currentColor" d="M114.34 24.71L66.98 24.71A13.56 13.56 0 0 0 57.39 28.68L29.3 56.77A16.86 16.86 0 0 0 29.3 80.61A16.86 16.86 0 0 0 53.14 80.61L74.91 58.84L90.06 58.84L60.72 88.18A27.57 27.57 0 0 1 21.73 88.18A27.57 27.57 0 0 1 21.73 49.2L49.82 21.11A24.27 24.27 0 0 1 66.98 14L103.63 14A10.71 10.71 0 0 1 114.34 24.71ZM101.75 45.93L71.4 45.93A4.36 4.36 0 0 0 68.31 47.21L40.97 74.55A0.39 0.39 0 0 1 40.42 74.55L35.64 69.78A3.4 3.4 0 0 1 35.64 64.96L60.86 39.75A14.91 14.91 0 0 1 71.4 35.38L112.3 35.38ZM106.29 72.88L72.47 106.71A24.9 24.9 0 0 1 36.43 105.85L53.09 105.85A14.86 14.86 0 0 0 63.6 101.49L99.25 65.84Z"/></svg>`

// Builder with no network calls, so copy and escaping are
// unit-testable (same split as desktop-callback-page / buildInvitationEmail).
export function inviteLandingPage(teamName: string | null): string {
  const team = teamName?.trim() ? escapeHtml(teamName.trim()) : ''
  const heading = team ? `Join <b>${team}</b> on Cerin` : 'Join your team on Cerin'

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Team invitation · Cerin</title>
<link rel="icon" href="${escapeHtml(publicWebUrl())}/favicon.svg" type="image/svg+xml" />
${PAGE_STYLE}</head>
<body><main class="card">
  ${BRAND_MARK}
  <p class="eyebrow">Team invitation</p>
  <h1>${heading}</h1>
  <p class="sub">Your invitation is waiting in the Cerin desktop app.</p>
  <ol class="steps">
    <li>Open Cerin, or download it if you don't have it yet.</li>
    <li>Sign in with the email address this invitation was sent to.</li>
  </ol>
  <a class="btn" href="${OPEN_APP_URL}">Open Cerin</a>
  <a class="btn secondary" href="${escapeHtml(DOWNLOAD_URL)}">Download Cerin</a>
  <p class="note">Cerin should open on its own if it's installed.</p>
</main>
<script>location.href = ${JSON.stringify(OPEN_APP_URL)}</script>
</body></html>`
}

export const inviteLandingRoutes = new Hono()

inviteLandingRoutes.get('/', (c) => {
  // Display-only; cap the length so a crafted link can't render a novel.
  const team = (c.req.query('team') ?? '').slice(0, 80)

  return c.html(inviteLandingPage(team || null))
})
