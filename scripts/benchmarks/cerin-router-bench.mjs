#!/usr/bin/env node
/**
 * Cerin Auto (`liquid/d1.3-ultra` decision router) vs Frontier Models Benchmark Harness.
 * Evaluates 20 deterministic tasks across 5 buckets (Routine, Coding, Ops/Tools, Hard Reasoning, Multimodal)
 * with programmatic ground-truth grading, exact USD cost tracking, and latency measurement.
 *
 * Usage:
 *   OPENROUTER_API_KEY=... node scripts/benchmarks/cerin-router-bench.mjs \
 *     --images /Volumes/Lexar/tmpw/cerin-bench/images \
 *     --out /Volumes/Lexar/tmpw/cerin-bench/results.json
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const API_KEY = process.env.OPENROUTER_API_KEY
if (!API_KEY) {
  console.error('OPENROUTER_API_KEY is required')
  process.exit(1)
}

function argVal(flag, fallback) {
  const idx = process.argv.indexOf(flag)
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback
}

const IMAGES_DIR = argVal('--images', '/Volumes/Lexar/tmpw/cerin-bench/images')
const OUT_PATH = argVal('--out', '/Volumes/Lexar/tmpw/cerin-bench/results.json')
const BASE = 'https://openrouter.ai/api'

const CERIN_MODELS = {
  decision: 'liquid/d1.3-ultra',
  fast: 'deepseek/deepseek-v4.1-flash-1017',
  fastMultimodal: 'meta/muse-ember',
  coder: 'openai/gpt-6.2-sol',
  pro: 'google/gemini-4-neon',
}

const SYSTEMS = [
  {
    id: 'cerin/auto',
    label: 'Cerin Auto (gpt-6.2-sol coder)',
    auto: true,
    coderModel: 'openai/gpt-6.2-sol',
  },
  {
    id: 'cerin/auto-dsv4',
    label: 'Cerin Auto (deepseek-v4-pro coder)',
    auto: true,
    coderModel: 'deepseek/deepseek-v4-pro',
  },
  { id: 'openai/gpt-6.2-sol', label: 'GPT-6.2 Sol' },
  { id: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5' },
  { id: 'anthropic/claude-opus-5.5', label: 'Claude Opus 5.5' },
  { id: 'google/gemini-4-neon', label: 'Gemini 4 Neon' },
]

function imgDataUrl(name) {
  const buf = readFileSync(join(IMAGES_DIR, name))
  return `data:image/png;base64,${buf.toString('base64')}`
}

function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const raw = fenced ? fenced[1] : text
  const start = raw.indexOf('{')
  const arrStart = raw.indexOf('[')
  const s = start >= 0 && (arrStart < 0 || start < arrStart) ? start : arrStart
  if (s < 0) return null
  const end = raw[s] === '[' ? raw.lastIndexOf(']') : raw.lastIndexOf('}')
  if (end < s) return null
  try {
    return JSON.parse(raw.slice(s, end + 1))
  } catch {
    return null
  }
}

function extractJsCode(text) {
  const m = text.match(/```(?:js|javascript|mjs|ts)?\s*([\s\S]*?)```/i)
  return (m ? m[1] : text).trim()
}

function runJsGrader(code, harness) {
  try {
    const script = `${code}\n\n${harness}\n`
    const out = execFileSync(process.execPath, ['--permission', '-e', script], {
      timeout: 4000,
      env: {},
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
    })
    return out.trim().endsWith('PASS')
  } catch {
    return false
  }
}

function buildTasks() {
  return [
    // === BUCKET A: ROUTINE / TRIAGE / EXTRACTION ===
    {
      id: 'routine-1-json-extract',
      bucket: 'routine',
      messages: [
        {
          role: 'user',
          content:
            'Extract JSON with exact keys {"vendor": string, "invoice_id": string, "total_cents": number, "currency": "USD"} from this email. Return ONLY JSON.\n\n"Hi team, thanks for renewing with Northstar Cloud LLC. Invoice #NS-90412 for $1,249.50 USD is due on Jan 15."',
        },
      ],
      grade: (txt) => {
        const j = extractJson(txt)
        return Boolean(
          j &&
          typeof j.vendor === 'string' &&
          j.vendor.toLowerCase().includes('northstar') &&
          j.invoice_id === 'NS-90412' &&
          j.total_cents === 124950 &&
          j.currency === 'USD',
        )
      },
    },
    {
      id: 'routine-2-ticket-triage',
      bucket: 'routine',
      messages: [
        {
          role: 'user',
          content:
            'Classify this support ticket into JSON {"priority": "P0"|"P1"|"P2", "category": "billing"|"auth"|"feature"}. Return ONLY JSON.\n\n"Every user in our workspace gets HTTP 401 on login after the deploy 5 minutes ago. Production is completely down."',
        },
      ],
      grade: (txt) => {
        const j = extractJson(txt)
        return Boolean(j && j.priority === 'P0' && j.category === 'auth')
      },
    },
    {
      id: 'routine-3-margin-math',
      bucket: 'routine',
      messages: [
        {
          role: 'user',
          content:
            'A SaaS plan charges $79/month. Stripe fee is 2.9% + $0.30. Compute cost is $7.90 and AI cost is $18.50. What is the exact net profit in dollars rounded to 2 decimal places? Reply with ONLY the number (e.g. 12.34).',
        },
      ],
      grade: (txt) => {
        // 79 - (79*0.029 + 0.30) - 7.90 - 18.50 = 79 - 2.591 - 26.40 = 50.009 -> 50.01
        const m = txt.match(/(\d+\.\d{2})/)
        return Boolean(m && Math.abs(Number(m[1]) - 50.01) <= 0.01)
      },
    },
    {
      id: 'routine-4-sql-query',
      bucket: 'routine',
      messages: [
        {
          role: 'user',
          content:
            "Given PostgreSQL table `orders(id, team_id, amount_cents, status, created_at)`, write a single SQL query returning the top 5 `team_id`s by total `amount_cents` for rows where `status = 'paid'` in descending order. Return ONLY SQL.",
        },
      ],
      grade: (txt) => {
        const u = txt.toUpperCase()
        return (
          u.includes('SELECT') &&
          u.includes('TEAM_ID') &&
          u.includes('SUM(') &&
          u.includes('AMOUNT_CENTS') &&
          u.includes("STATUS = 'PAID'") &&
          u.includes('GROUP BY') &&
          u.includes('ORDER BY') &&
          u.includes('DESC') &&
          u.includes('LIMIT 5')
        )
      },
    },

    // === BUCKET B: SOFTWARE ENGINEERING / CODING ===
    {
      id: 'code-1-jsonc-stripper',
      bucket: 'coding',
      messages: [
        {
          role: 'user',
          content:
            'Write a plain JavaScript function `stripJsonc(input)` that removes `//` line comments, `/* ... */` block comments, and trailing commas before `}` or `]`, while NEVER modifying `//`, `/*`, or `, }` inside double-quoted JSON strings (including escaped quotes `\\"`). Throw an Error on unterminated `/*` block comment. Return ONLY a single ```js code block defining `function stripJsonc(input)`.',
        },
      ],
      grade: (txt) =>
        runJsGrader(
          extractJsCode(txt),
          `
const cases = [
  ['{"url": "https://a.com//x", "note": "a, }", /* c */ "n": [1, 2,],}', { url: 'https://a.com//x', note: 'a, }', n: [1, 2] }],
  ['{"s": "escaped \\\\" // still string /* ok */", "k": 1, // tail\\n}', { s: 'escaped " // still string /* ok */', k: 1 }],
];
for (const [src, exp] of cases) {
  const got = JSON.parse(stripJsonc(src));
  if (JSON.stringify(got) !== JSON.stringify(exp)) throw new Error('mismatch');
}
let threw = false;
try { stripJsonc('{"a": 1 /* unterminated'); } catch { threw = true; }
if (!threw) throw new Error('expected throw on unterminated block comment');
console.log('PASS');
`,
        ),
    },
    {
      id: 'code-2-lex-toposort',
      bucket: 'coding',
      messages: [
        {
          role: 'user',
          content:
            'Write a plain JavaScript function `lexTopoSort(nodes, edges)` where `nodes` is an array of strings and `edges` is an array of `[from, to]` pairs meaning `from` must come before `to`. Return the lexicographically smallest valid topological ordering as an array of strings, or `null` if a cycle exists. Return ONLY a single ```js code block defining `function lexTopoSort(nodes, edges)`.',
        },
      ],
      grade: (txt) =>
        runJsGrader(
          extractJsCode(txt),
          `
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
if (!eq(lexTopoSort(['c','a','b','d'], [['c','d'],['b','d']]), ['a','b','c','d'])) throw new Error('1');
if (!eq(lexTopoSort(['a','b','c'], [['b','a'],['c','b']]), ['c','b','a'])) throw new Error('2');
if (!eq(lexTopoSort(['a','b'], [['a','b'],['b','a']]), null)) throw new Error('3');
if (!eq(lexTopoSort(['d','c','b','a'], [['d','b'],['c','a']]), ['c','a','d','b'])) throw new Error('4');
console.log('PASS');
`,
        ),
    },
    {
      id: 'code-3-interval-merge-subtract',
      bucket: 'coding',
      messages: [
        {
          role: 'user',
          content:
            'Write a plain JavaScript function `subtractIntervals(base, remove)` where `base` and `remove` are arrays of half-open numeric intervals `[start, end]` (`start < end`, unsorted, possibly overlapping). Return the sorted, merged, disjoint array of intervals representing `(union of base) \\ (union of remove)`. Return ONLY a single ```js code block defining `function subtractIntervals(base, remove)`.',
        },
      ],
      grade: (txt) =>
        runJsGrader(
          extractJsCode(txt),
          `
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
if (!eq(subtractIntervals([[0, 10], [10, 20]], [[5, 15]]), [[0, 5], [15, 20]])) throw new Error('1');
if (!eq(subtractIntervals([[1, 5], [2, 8]], [[0, 2], [4, 6], [7, 10]]), [[2, 4], [6, 7]])) throw new Error('2');
if (!eq(subtractIntervals([[1, 4]], [[1, 4]]), [])) throw new Error('3');
if (!eq(subtractIntervals([[5, 10], [0, 3]], []), [[0, 3], [5, 10]])) throw new Error('4');
console.log('PASS');
`,
        ),
    },
    {
      id: 'code-4-lru-ttl',
      bucket: 'coding',
      messages: [
        {
          role: 'user',
          content:
            'Write a plain JavaScript class `TtlLruCache` with constructor `(capacity, nowFn = () => Date.now())` and methods `set(key, value, ttlMs)` and `get(key)` (returns `undefined` if missing or expired when `nowFn() >= expiresAt`). Accessing a valid entry via `get` refreshes its recency; updating an existing key refreshes recency and TTL; evict expired entries or least-recently-used entry when inserting past `capacity`. Return ONLY a single ```js code block defining `class TtlLruCache`.',
        },
      ],
      grade: (txt) =>
        runJsGrader(
          extractJsCode(txt),
          `
let t = 1000;
const c = new TtlLruCache(2, () => t);
c.set('a', 1, 100);
c.set('b', 2, 500);
if (c.get('a') !== 1) throw new Error('1');
c.set('c', 3, 500); // evicts b since a was touched
if (c.get('b') !== undefined) throw new Error('2');
if (c.get('a') !== 1 || c.get('c') !== 3) throw new Error('3');
t = 1100; // a expired
if (c.get('a') !== undefined) throw new Error('4');
c.set('d', 4, 500); // should NOT evict c because a is expired
if (c.get('c') !== 3 || c.get('d') !== 4) throw new Error('5');
console.log('PASS');
`,
        ),
    },

    // === BUCKET C: OPS / TOOL SCHEMAS / MULTI-CONSTRAINT ===
    {
      id: 'ops-1-billing-reconcile',
      bucket: 'ops',
      messages: [
        {
          role: 'user',
          content:
            'Compute the exact resulting entitlements for 3 Stripe customers. Rules: Base plans are starter=2 vCPU ($10 AI/mo), pro=4 vCPU ($30 AI/mo), scale=8 vCPU ($85 AI/mo). Only statuses active/trialing/past_due count; canceled/incomplete do not. If a customer has multiple base plans, take the MAX base vCPU. Add-on boxes add `2 * quantity` vCPU across all entitled subscriptions. Return ONLY JSON `{"c1":{"vcpus":n,"monthly_ai":n},"c2":{"vcpus":n,"monthly_ai":n},"c3":{"vcpus":n,"monthly_ai":n}}`.\n\nCustomers:\n- c1: active starter (qty 1) + active addon (qty 3)\n- c2: canceled scale (qty 1) + past_due pro (qty 1) + active addon (qty 1)\n- c3: incomplete pro (qty 1) + active addon (qty 2)',
        },
      ],
      grade: (txt) => {
        const j = extractJson(txt)
        return Boolean(
          j &&
          j.c1?.vcpus === 8 &&
          j.c1?.monthly_ai === 10 &&
          j.c2?.vcpus === 6 &&
          j.c2?.monthly_ai === 30 &&
          j.c3?.vcpus === 4 &&
          j.c3?.monthly_ai === 0,
        )
      },
    },
    {
      id: 'ops-2-constraint-scheduler',
      bucket: 'ops',
      messages: [
        {
          role: 'user',
          content:
            'Assign 4 bots (Ops, Finance, Growth, Coder) to 4 time slots (1, 2, 3, 4), one bot per slot, satisfying ALL constraints:\n1. Coder runs immediately after Ops (slot(Coder) = slot(Ops) + 1).\n2. Finance cannot run in slot 1 or slot 4.\n3. Growth runs in an earlier slot than Finance.\n4. Ops does not run in slot 1.\nReturn ONLY JSON `{"Ops":n,"Finance":n,"Growth":n,"Coder":n}`.',
        },
      ],
      grade: (txt) => {
        const j = extractJson(txt)
        if (!j) return false
        const vals = [j.Ops, j.Finance, j.Growth, j.Coder]
        if (new Set(vals).size !== 4 || vals.some((v) => ![1, 2, 3, 4].includes(v))) return false
        return (
          j.Coder === j.Ops + 1 &&
          j.Finance !== 1 &&
          j.Finance !== 4 &&
          j.Growth < j.Finance &&
          j.Ops !== 1
        )
      },
    },
    {
      id: 'ops-3-log-root-cause',
      bucket: 'ops',
      messages: [
        {
          role: 'user',
          content:
            'Analyze these JSON logs and return ONLY JSON `{"root_request_id": string, "failing_service": string, "error_code": string}` identifying the exact root-cause failure that cascaded:\n\n' +
            [
              '{"ts":"13:00:01","svc":"gateway","req":"req-100","status":200,"ms":12}',
              '{"ts":"13:00:02","svc":"gateway","req":"req-101","status":502,"upstream":"billing","ms":15002}',
              '{"ts":"13:00:02","svc":"billing","req":"req-101","event":"downstream_timeout","target":"credits-ledger","code":"ETIMEDOUT"}',
              '{"ts":"13:00:01","svc":"credits-ledger","req":"req-101","event":"lock_contention","error_code":"BILLING_LOCK_DEADLOCK","team":"t9"}',
              '{"ts":"13:00:03","svc":"gateway","req":"req-102","status":200,"ms":9}',
            ].join('\n'),
        },
      ],
      grade: (txt) => {
        const j = extractJson(txt)
        return Boolean(
          j &&
          j.root_request_id === 'req-101' &&
          j.failing_service === 'credits-ledger' &&
          j.error_code === 'BILLING_LOCK_DEADLOCK',
        )
      },
    },
    {
      id: 'ops-4-tool-call-synthesis',
      bucket: 'ops',
      messages: [
        {
          role: 'user',
          content:
            'You must produce a valid JSON tool call matching schema `{"tool":"provision_box","args":{"team_id":string,"vcpus":2|4|8,"region":"iad"|"ewr"|"sjc","idle_pause_minutes":integer(5..1440),"share_with_team":boolean}}`. User says: "Spin up a medium 4-core cloud box in Virginia for team tm_77, pause it after half an hour idle, and keep it private to me only." Return ONLY JSON.',
        },
      ],
      grade: (txt) => {
        const j = extractJson(txt)
        return Boolean(
          j &&
          j.tool === 'provision_box' &&
          j.args?.team_id === 'tm_77' &&
          j.args?.vcpus === 4 &&
          j.args?.region === 'iad' &&
          j.args?.idle_pause_minutes === 30 &&
          j.args?.share_with_team === false,
        )
      },
    },

    // === BUCKET D: HARD MATH / LOGIC / CONCURRENCY / SECURITY ===
    {
      id: 'hard-1-bayes-diagnostic',
      bucket: 'hard',
      messages: [
        {
          role: 'user',
          content:
            'In a fleet of servers, 2% have a defective NVMe controller. A diagnostic probe catches 95% of defective controllers (true positive rate 0.95) and has a 5% false positive rate on healthy controllers. Two INDEPENDENT runs of the probe on the SAME server both return POSITIVE. What is the exact posterior probability (as a percentage rounded to 2 decimal places) that this server has a defective controller? Return ONLY JSON `{"percent": number}`.',
        },
      ],
      grade: (txt) => {
        // P(D|++) = (0.02 * 0.95^2) / (0.02 * 0.95^2 + 0.98 * 0.05^2) = 0.01805 / (0.01805 + 0.00245) = 0.01805 / 0.0205 = 88.04878% -> 88.05
        const j = extractJson(txt)
        return Boolean(j && typeof j.percent === 'number' && Math.abs(j.percent - 88.05) <= 0.05)
      },
    },
    {
      id: 'hard-2-modular-exponent',
      bucket: 'hard',
      messages: [
        {
          role: 'user',
          content:
            'Compute the exact value of `7^2026 mod 100` (the last two digits of 7 raised to the power 2026). Show no prose; return ONLY JSON `{"answer": integer}`.',
        },
      ],
      grade: (txt) => {
        // 7^4 = 2401 ≡ 1 (mod 100); 2026 = 4*506 + 2 -> 7^2 = 49
        const j = extractJson(txt)
        return Boolean(j && j.answer === 49)
      },
    },
    {
      id: 'hard-3-concurrency-race',
      bucket: 'hard',
      messages: [
        {
          role: 'user',
          content:
            'Find the exact bug in this webhook credit-grant pseudocode:\n```ts\nasync function grant(teamId, addUsd, eventId) {\n  const seen = await db.events.findOne({ id: eventId });\n  if (seen) return;\n  await openRouter.patchLimit(teamId, currentLimit + addUsd);\n  await db.credits.inc(teamId, addUsd);\n  await db.events.insert({ id: eventId });\n}\n```\nWhich two specific failure modes can double-credit a customer? Return ONLY JSON `{"double_credit_on_concurrent_delivery": boolean, "double_credit_on_crash_before_event_insert": boolean, "safe_fix_requires_unique_claim_before_side_effect": boolean, "should_use_idempotent_total_not_delta": boolean}`.',
        },
      ],
      grade: (txt) => {
        const j = extractJson(txt)
        return Boolean(
          j &&
          j.double_credit_on_concurrent_delivery === true &&
          j.double_credit_on_crash_before_event_insert === true &&
          j.safe_fix_requires_unique_claim_before_side_effect === true &&
          j.should_use_idempotent_total_not_delta === true,
        )
      },
    },
    {
      id: 'hard-4-bellman-ford-paths',
      bucket: 'hard',
      messages: [
        {
          role: 'user',
          content:
            'A directed weighted graph has vertices A, B, C, D, E and edges: A->B (4), A->C (2), B->C (-3), C->D (2), B->D (5), D->E (-1), C->E (4), E->B (2). What is the shortest path distance from A to E (no negative cycle exists — verify)? Return ONLY JSON `{"distance": integer, "has_negative_cycle": boolean}`.',
        },
      ],
      grade: (txt) => {
        // Check cycle B->C(-3)->D(2)->E(-1)->B(2) = 0 (not negative!); B->C(-3)->E(4)->B(2) = +3.
        // Paths A->E: A->B(4)->C(-3)=1->D(2)=3->E(-1)=2! Wait: A->C(2)->D(2)=4->E(-1)=3. So A->B->C->D->E = 4-3+2-1 = 2!
        const j = extractJson(txt)
        return Boolean(j && j.distance === 2 && j.has_negative_cycle === false)
      },
    },

    // === BUCKET E: MULTIMODAL VISION ===
    {
      id: 'mm-1-bar-chart',
      bucket: 'multimodal',
      multimodal: true,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Read this bar chart and return ONLY JSON `{"highest_quarter": "Q1"|"Q2"|"Q3"|"Q4", "total_k": integer}`.',
            },
            { type: 'image_url', image_url: { url: imgDataUrl('chart_revenue.png') } },
          ],
        },
      ],
      grade: (txt) => {
        const j = extractJson(txt)
        return Boolean(j && j.highest_quarter === 'Q4' && j.total_k === 250)
      },
    },
    {
      id: 'mm-2-status-card',
      bucket: 'multimodal',
      multimodal: true,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Extract exact fields from this dashboard screenshot. Return ONLY JSON `{"status": string, "active_boxes": integer, "paused_boxes": integer, "error_code": string, "region": string}`.',
            },
            { type: 'image_url', image_url: { url: imgDataUrl('status_card.png') } },
          ],
        },
      ],
      grade: (txt) => {
        const j = extractJson(txt)
        return Boolean(
          j &&
          String(j.status).toUpperCase() === 'DEGRADED' &&
          j.active_boxes === 14 &&
          j.paused_boxes === 37 &&
          j.error_code === 'ERR_POOL_429' &&
          j.region === 'iad-primary',
        )
      },
    },
    {
      id: 'mm-3-invoice-sum',
      bucket: 'multimodal',
      multimodal: true,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Read this invoice image, multiply each Qty * Unit Price, and compute the grand total in USD. Return ONLY JSON `{"invoice_number": string, "grand_total_usd": integer}`.',
            },
            { type: 'image_url', image_url: { url: imgDataUrl('invoice_table.png') } },
          ],
        },
      ],
      grade: (txt) => {
        // 79*1 + 15*3 + 100*1 = 79 + 45 + 100 = 224
        const j = extractJson(txt)
        return Boolean(j && String(j.invoice_number).includes('8842') && j.grand_total_usd === 224)
      },
    },
    {
      id: 'mm-4-shape-count',
      bucket: 'multimodal',
      multimodal: true,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Count the blue circles and red squares in this image. Return ONLY JSON `{"blue_circles": integer, "red_squares": integer, "total_shapes": integer}`.',
            },
            { type: 'image_url', image_url: { url: imgDataUrl('shapes_count.png') } },
          ],
        },
      ],
      grade: (txt) => {
        const j = extractJson(txt)
        return Boolean(j && j.blue_circles === 5 && j.red_squares === 3 && j.total_shapes === 8)
      },
    },
  ]
}

async function routeWithD13(task, coderModel = CERIN_MODELS.coder) {
  const userContent = task.messages[0].content
  const text =
    typeof userContent === 'string'
      ? userContent
      : userContent
          .filter((p) => p.type === 'text')
          .map((p) => p.text)
          .join('\n')
  const state = `Context: turns=1, tools_available=0, multimodal=${String(Boolean(task.multimodal))}\n\nCurrent user request: ${text.slice(0, 2800)}`
  const t0 = Date.now()
  const res = await fetch(`${BASE}/alpha/decisions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://cerin.ai',
      'X-Title': 'Cerin Router Bench',
    },
    body: JSON.stringify({
      model: CERIN_MODELS.decision,
      state,
      questions: {
        tier: {
          type: 'choice',
          instructions:
            'Select the cheapest model tier that will solve this request with frontier-grade accuracy on the first try.',
          criteria: {
            fast: 'Simple lookup, greeting, short reply, summary, formatting, status check, classification, straightforward image/chart/screenshot extraction, or trivial edit',
            coder:
              'Software engineering, debugging, multi-file code edits, SQL/API integration, tests, scripts, or tool-heavy workflows',
            pro: 'Hard architecture design, subtle concurrency or security analysis, multi-step mathematical proofs, high-stakes legal/financial reasoning, or deep strategic synthesis',
          },
        },
      },
    }),
    signal: AbortSignal.timeout(1200),
  })
  const dt = Date.now() - t0
  if (!res.ok) throw new Error(`d1.3 HTTP ${res.status}`)
  const data = await res.json()
  const ans = data.answers?.tier
  const fastProb = typeof ans?.probabilities?.fast === 'number' ? ans.probabilities.fast : 1
  const proProb = typeof ans?.probabilities?.pro === 'number' ? ans.probabilities.pro : 0
  let tier = ans?.choice || 'coder'
  if (tier === 'fast' && fastProb < 0.65) tier = 'coder'
  if (tier === 'coder' && proProb >= 0.4) tier = 'pro'
  const upstreamModel =
    tier === 'fast'
      ? task.multimodal
        ? CERIN_MODELS.fastMultimodal
        : CERIN_MODELS.fast
      : tier === 'pro'
        ? CERIN_MODELS.pro
        : coderModel
  return {
    tier: tier === 'fast' && task.multimodal ? 'fast-multimodal' : tier,
    upstreamModel,
    routerMs: dt,
    routerCost: Number(data.usage?.cost ?? 0),
  }
}

async function callModel(modelId, messages) {
  const t0 = Date.now()
  const res = await fetch(`${BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://cerin.ai',
      'X-Title': 'Cerin Router Bench',
    },
    body: JSON.stringify({
      model: modelId,
      messages,
      temperature: 0,
      max_tokens: 8192,
    }),
    signal: AbortSignal.timeout(90_000),
  })
  const dt = Date.now() - t0
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    return {
      ok: false,
      text: '',
      ms: dt,
      cost: 0,
      error: body?.error?.message || `HTTP ${res.status}`,
    }
  }
  const msg = body.choices?.[0]?.message?.content
  const text =
    typeof msg === 'string'
      ? msg
      : Array.isArray(msg)
        ? msg.map((p) => p.text || '').join('\n')
        : ''
  const cost = Number(body.usage?.cost ?? 0)
  return { ok: true, text, ms: dt, cost }
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length)
  let next = 0
  async function worker() {
    while (true) {
      const idx = next++
      if (idx >= items.length) return
      results[idx] = await fn(items[idx], idx)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))
  return results
}

async function main() {
  const tasks = buildTasks()
  const summary = []
  const detailed = {}

  for (const sys of SYSTEMS) {
    console.error(`\n>>> Running ${sys.label} (${tasks.length} tasks)...`)
    const runs = await runPool(tasks, 4, async (task) => {
      let modelToCall = sys.id
      let routedTier = 'fixed'
      let routerMs = 0
      let routerCost = 0
      if (sys.auto) {
        try {
          const r = await routeWithD13(task, sys.coderModel)
          modelToCall = r.upstreamModel
          routedTier = r.tier
          routerMs = r.routerMs
          routerCost = r.routerCost
        } catch (err) {
          modelToCall = sys.coderModel || CERIN_MODELS.coder
          routedTier = 'fallback'
        }
      }
      const res = await callModel(modelToCall, task.messages)
      const passed = res.ok && task.grade(res.text)
      return {
        taskId: task.id,
        bucket: task.bucket,
        passed,
        routedTier,
        modelUsed: modelToCall,
        routerMs,
        inferenceMs: res.ms,
        totalMs: routerMs + res.ms,
        routerCost,
        inferenceCost: res.cost,
        totalCost: routerCost + res.cost,
        error: res.error || null,
      }
    })

    const passedCount = runs.filter((r) => r.passed).length
    const totalCost = runs.reduce((a, r) => a + r.totalCost, 0)
    const latencies = runs.map((r) => r.totalMs).sort((a, b) => a - b)
    const p50Ms = latencies[Math.floor(latencies.length / 2)] || 0
    const avgMs = Math.round(runs.reduce((a, r) => a + r.totalMs, 0) / runs.length)
    const byBucket = {}
    for (const b of ['routine', 'coding', 'ops', 'hard', 'multimodal']) {
      const br = runs.filter((r) => r.bucket === b)
      byBucket[b] = `${br.filter((r) => r.passed).length}/${br.length}`
    }
    const tierCounts = {}
    for (const r of runs) tierCounts[r.routedTier] = (tierCounts[r.routedTier] || 0) + 1

    const row = {
      id: sys.id,
      label: sys.label,
      passed: passedCount,
      total: runs.length,
      accuracyPct: Math.round((passedCount / runs.length) * 1000) / 10,
      totalCostUsd: Number(totalCost.toFixed(5)),
      costPerResolvedUsd: passedCount > 0 ? Number((totalCost / passedCount).toFixed(5)) : null,
      p50Ms,
      avgMs,
      byBucket,
      tierCounts,
    }
    summary.push(row)
    detailed[sys.id] = runs
    console.error(
      `    ${sys.label}: ${passedCount}/${runs.length} (${row.accuracyPct}%) | cost=$${row.totalCostUsd.toFixed(4)} | p50=${p50Ms}ms | tiers=${JSON.stringify(tierCounts)}`,
    )
  }

  writeFileSync(
    OUT_PATH,
    JSON.stringify({ generatedAt: new Date().toISOString(), summary, detailed }, null, 2),
  )
  console.log(JSON.stringify(summary, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
