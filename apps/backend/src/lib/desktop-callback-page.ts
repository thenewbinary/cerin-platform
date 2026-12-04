// Connector OAuth callbacks must not end in a bare 302 to the cerin:// deep
// link: a custom-scheme navigation never commits a document, so the provider's
// authorize page (and its submit spinner) would stay on screen forever. This
// page commits, then fires the same deep link from script.

import { publicWebUrl } from '@/lib/public-urls'

import type { Context } from 'hono'

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

// Cerin's design tokens (packages/design-tokens): ink canvas, lifted sheet,
// control hairline, and an ink primary action with no brand color.
const PAGE_STYLE = `<style>
  :root{color-scheme:dark light;--canvas:#0E0E10;--sheet:#171719;--sunken:#262629;--line:#343439;--focus:#A2A5AF;--text:#F7F7F8;--text-2:#C5C7CE;--text-3:#A2A5AF;--action:#F7F7F8;--action-ink:#0E0E10;--action-hover:#FFFFFF;--success:#5FB57E;--shadow:0 1px 0 rgba(255,255,255,.04) inset,0 24px 48px -24px rgba(0,0,0,.6)}
  @media (prefers-color-scheme:light){:root{--canvas:#F7F7F8;--sheet:#FFFFFF;--sunken:#F0F0F2;--line:#E3E2E5;--focus:#4D5564;--text:#0E0E10;--text-2:#4D5564;--text-3:#626773;--action:#0E0E10;--action-ink:#FFFFFF;--action-hover:#26262A;--success:#2B7346;--shadow:0 1px 2px rgba(14,14,16,.04),0 16px 40px -20px rgba(14,14,16,.18)}}
  *{box-sizing:border-box}
  html,body{height:100%}
  body{margin:0;display:flex;align-items:center;justify-content:center;padding:24px;min-height:100vh;background:var(--canvas);color:var(--text);font:14px/1.5 Inter,Geist,ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
  .card{width:400px;max-width:100%;padding:32px;background:var(--sheet);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow);text-align:center}
  .mark{display:block;width:40px;height:40px;margin:0 auto 20px;color:var(--text)}
  .pill{display:inline-flex;align-items:center;gap:6px;margin:0 0 14px;padding:3px 10px 3px 8px;border:1px solid var(--line);border-radius:999px;color:var(--text-2);font-size:12px;font-weight:500;line-height:18px}
  .dot{width:6px;height:6px;border-radius:50%;background:var(--success);box-shadow:0 0 0 3px color-mix(in srgb,var(--success) 22%,transparent);animation:pulse 1.6s ease-in-out infinite}
  .dot-muted{width:6px;height:6px;border-radius:50%;background:var(--text-3)}
  @keyframes pulse{50%{opacity:.45}}
  @media (prefers-reduced-motion:reduce){.dot{animation:none}}
  h1{margin:0 0 8px;font-size:20px;font-weight:600;line-height:1.25;letter-spacing:-.02em;text-wrap:balance}
  p.sub{margin:0 0 24px;color:var(--text-2);font-size:14px;line-height:1.55;text-wrap:pretty}
  .summary{margin:0 0 24px;border:1px solid var(--line);border-radius:12px;background:var(--sunken);text-align:left;overflow:hidden}
  .row{display:flex;align-items:baseline;justify-content:space-between;gap:16px;padding:12px 14px}
  .row+.row{border-top:1px solid var(--line)}
  .label{color:var(--text-3);font-size:12.5px;white-space:nowrap}
  .value{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;font-size:13.5px}
  form{margin:0}
  .btn{display:flex;align-items:center;justify-content:center;width:100%;height:40px;padding:0 18px;border:0;border-radius:10px;background:var(--action);color:var(--action-ink);font:inherit;font-weight:500;letter-spacing:-.005em;text-decoration:none;cursor:pointer;transition:background-color .15s ease,transform .1s ease}
  .btn:hover{background:var(--action-hover)}
  .btn:active{transform:scale(.985)}
  .btn:focus-visible{outline:2px solid var(--focus);outline-offset:3px}
  .note{margin:16px 0 0;color:var(--text-3);font-size:12.5px;line-height:1.5}
</style>`

// The Cerin mark from apps/desktop/public/logo-dark-bg.svg, filled with
// currentColor so it follows the page's light or dark ink.
const BRAND_MARK = `<svg class="mark" viewBox="12 12 104 104" aria-hidden="true" focusable="false"><path fill="currentColor" d="M114.34 24.71L66.98 24.71A13.56 13.56 0 0 0 57.39 28.68L29.3 56.77A16.86 16.86 0 0 0 29.3 80.61A16.86 16.86 0 0 0 53.14 80.61L74.91 58.84L90.06 58.84L60.72 88.18A27.57 27.57 0 0 1 21.73 88.18A27.57 27.57 0 0 1 21.73 49.2L49.82 21.11A24.27 24.27 0 0 1 66.98 14L103.63 14A10.71 10.71 0 0 1 114.34 24.71ZM101.75 45.93L71.4 45.93A4.36 4.36 0 0 0 68.31 47.21L40.97 74.55A0.39 0.39 0 0 1 40.42 74.55L35.64 69.78A3.4 3.4 0 0 1 35.64 64.96L60.86 39.75A14.91 14.91 0 0 1 71.4 35.38L112.3 35.38ZM106.29 72.88L72.47 106.71A24.9 24.9 0 0 1 36.43 105.85L53.09 105.85A14.86 14.86 0 0 0 63.6 101.49L99.25 65.84Z"/></svg>`

function pageHead(): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Cerin</title>
<link rel="icon" href="${escapeHtml(publicWebUrl())}/favicon.svg" type="image/svg+xml" />
${PAGE_STYLE}</head>`
}

export function desktopCallbackPage(deepLink: string): string {
  const href = escapeHtml(deepLink)
  const js = JSON.stringify(deepLink).replaceAll('<', '\\u003c')

  return `${pageHead()}
<body><main class="card">
  ${BRAND_MARK}
  <div class="pill" role="status"><span class="dot"></span>Handing off to the app</div>
  <h1>Returning to Cerin&hellip;</h1>
  <p class="sub">Cerin should open on its own. If it doesn't, use the button below.</p>
  <a class="btn" href="${href}">Open Cerin</a>
  <p class="note">You can close this window once Cerin is open.</p>
</main>
<script>location.href = ${js}</script>
</body></html>`
}

// Build the cerin://<host> deep link from params and return the landing page
// as the response. Shared by every connector's OAuth /setup callback so the
// escaping boundary and page markup live in exactly one place.
export function desktopCallbackResponse(
  c: Context,
  baseUrl: string,
  params: Record<string, string>,
) {
  const u = new URL(baseUrl)

  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)

  return c.html(desktopCallbackPage(u.toString()))
}

export function desktopCallbackExpiredPage(openAppUrl = 'cerin://open'): string {
  const href = escapeHtml(openAppUrl)

  return `${pageHead()}
<body><main class="card">
  ${BRAND_MARK}
  <div class="pill" role="status"><span class="dot-muted"></span>Link expired</div>
  <h1>This connection link has expired</h1>
  <p class="sub">Connection links are single-use and expire after 10 minutes. Return to Cerin to start a new connection.</p>
  <a class="btn" href="${href}">Open Cerin</a>
  <p class="note">You can safely close this tab.</p>
</main>
</body></html>`
}

export function desktopCallbackExpiredResponse(c: Context, openAppUrl = 'cerin://open') {
  c.header('Cache-Control', 'no-store')

  return c.html(desktopCallbackExpiredPage(openAppUrl), 410)
}

/** Asks the person who finished GitHub's flow to confirm where the installation goes. */
export function githubInstallConfirmPage(args: {
  accountLogin: string
  teamName: string
  action: string
  state: string
}): string {
  return `${pageHead()}
<body><main class="card">
  ${BRAND_MARK}
  <h1>Connect GitHub to Cerin</h1>
  <p class="sub">This gives the Cerin team access to the GitHub App installation. Only continue if you started this from that team.</p>
  <div class="summary">
    <div class="row"><span class="label">GitHub account</span><span class="value">${escapeHtml(args.accountLogin)}</span></div>
    <div class="row"><span class="label">Cerin team</span><span class="value">${escapeHtml(args.teamName)}</span></div>
  </div>
  <form method="post" action="${escapeHtml(args.action)}">
    <input type="hidden" name="state" value="${escapeHtml(args.state)}" />
    <button class="btn" type="submit">Connect</button>
  </form>
</main></body></html>`
}
