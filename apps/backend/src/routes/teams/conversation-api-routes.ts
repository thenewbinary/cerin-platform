import { CONNECTOR_COLLECTIONS } from './conversation-denial'

const ROUTES: { method: string; path: RegExp }[] = [
  { method: 'POST', path: /^\/(?:trello|figma|supabase)-integrations\/[^/]+\/execute$/u },
  {
    method: 'POST',
    path: /^\/(?:slack-integrations|linear-workspaces|jira-sites|asana-accounts|sentry-accounts|gitlab-bindings|cloudflare-accounts)\/[^/]+\/proxy$/u,
  },
  { method: 'GET', path: /^\/gcp-projects\/[^/]+\/firebase\/(?:project|apps)$/u },
  { method: 'GET', path: /^\/aws-accounts\/[^/]+\/credentials$/u },
  {
    method: 'GET',
    path: /^\/aws-accounts\/[^/]+\/clusters\/[^/]+\/(?:kubeconfig|exec-credential)$/u,
  },
  { method: 'GET', path: /^\/gcp-projects\/[^/]+\/credentials$/u },
  {
    method: 'GET',
    path: /^\/gcp-projects\/[^/]+\/clusters\/[^/]+\/(?:kubeconfig|exec-credential)$/u,
  },
  {
    method: 'GET',
    path: /^\/(?:linode|hetzner)-accounts\/[^/]+\/credentials$/u,
  },
  {
    method: 'GET',
    path: /^\/(?:tencent|aliyun|volcengine|azure|huawei)-accounts\/[^/]+\/credentials$/u,
  },
  {
    method: 'GET',
    path: /^\/(?:betterstack-integrations|resend-integrations|posthog-integrations|plaud-accounts)\/[^/]+\/credentials$/u,
  },
  {
    method: '*',
    path: /^\/uptime-kuma-instances\/[^/]+\/monitors(?:\/[^/]+)?(?:\/pause|\/resume)?$/u,
  },
  { method: 'GET', path: /^\/tailscale-clients\/[^/]+\/credentials$/u },
  { method: 'POST', path: /^\/tailscale-clients\/[^/]+\/tailnet-sessions$/u },
  {
    method: 'GET',
    path: /^\/zeabur-providers\/[^/]+\/(?:credentials|projects|servers)$/u,
  },
]

const CONNECTOR_DEEP_READ_COLLECTIONS = new Set(['github-installations', 'sonarqube-integrations'])
const CONNECTOR_DEEP_READ_PATHS = [
  /^gitlab-bindings\/[^/]+\/(?:namespaces|projects|projects\/[^/]+\/(?:merge-requests|pipelines))$/u,
  /^notion-integrations\/[^/]+\/credentials$/u,
  /^upstash-accounts\/[^/]+\/(?:credentials|databases)$/u,
  /^vanta-integrations\/[^/]+\/tests$/u,
  /^secureframe-integrations\/[^/]+\/tests$/u,
  // Read-only instance and cluster lists for the cloud accounts whose skills
  // and prompt tell the agent to prefer them over the provider CLI. Exactly
  // these GETs: binding management and `/clusters/<id>/kubeconfig` stay denied.
  /^tencent-accounts\/[^/]+\/(?:clusters|cvm-instances)$/u,
  /^aliyun-accounts\/[^/]+\/(?:clusters|ecs-instances|swas-instances)$/u,
  /^volcengine-accounts\/[^/]+\/(?:clusters|ecs-instances)$/u,
]

// Domain resources use their canonical team REST handlers. Unlike the
// selected-credential routes above, these requests must continue through the
// normal team router so validation, role checks, serialization, and auditing
// stay identical for Desktop and conversation callers.
const CANONICAL_ROUTES: { method: string; path: RegExp }[] = [
  { method: 'GET', path: /^\/slack\/mappings$/u },
  { method: 'PUT', path: /^\/slack\/mappings$/u },
  { method: 'POST', path: /^\/slack\/mappings\/[^/]+\/[^/]+\/bots$/u },
  { method: 'DELETE', path: /^\/slack\/mappings\/[^/]+\/[^/]+(?:\/bots\/[^/]+)?$/u },
  { method: 'GET', path: /^\/members(?:\/[^/]+)?$/u },
  { method: 'GET', path: /^\/personal-credentials\/[^/]+\/token$/u },
  { method: 'GET', path: /^\/composio\/tools$/u },
  { method: 'GET', path: /^\/composio\/downloads\/[A-Za-z0-9_-]{16,128}$/u },
  { method: 'POST', path: /^\/composio\/execute$/u },
  { method: 'GET', path: /^\/connectors\/catalog$/u },
  { method: 'GET', path: /^\/agent-changes$/u },
  { method: 'GET', path: /^\/boards(?:\/[^/]+(?:\/items(?:\/[^/]+)?)?)?$/u },
  { method: 'POST', path: /^\/boards(?:\/[^/]+\/items)?$/u },
  { method: 'PATCH', path: /^\/boards\/[^/]+(?:\/items\/[^/]+)?$/u },
  { method: 'DELETE', path: /^\/boards\/[^/]+(?:\/items\/[^/]+)?$/u },
  { method: '*', path: /^\/(?:cost-)?dashboards(?:\/|$)/u },
  { method: '*', path: /^\/architecture-diagrams(?:\/|$)/u },
  { method: '*', path: /^\/designs(?:\/|$)/u },
  { method: '*', path: /^\/agent-triggers(?:\/|$)/u },
  { method: '*', path: /^\/agent-reminders(?:\/|$)/u },
  { method: '*', path: /^\/knowledge(?:\/|$)/u },
  { method: '*', path: /^\/instructions(?:\/|$)/u },
  // Reads, plus the two writes an agent has in the team's Discord server.
  { method: 'GET', path: /^\/discord(?:\/|$)/u },
  { method: 'POST', path: /^\/discord\/channels\/[^/]+\/messages$/u },
  {
    method: 'PUT',
    path: /^\/discord\/channels\/[^/]+\/messages\/[^/]+\/reactions\/[^/]+$/u,
  },
  { method: 'GET', path: /^\/database-connections\/?$/u },
  {
    method: 'GET',
    path: /^\/database-connections\/[^/]+(?:\/catalog(?:\/collections|\/collection)?)?$/u,
  },
  {
    method: 'POST',
    path: /^\/database-connections\/[^/]+\/query\/mongodb$/u,
  },
  // Hidden Cerin Model Router: Bots can check team credit balance, list public
  // `cerin/*` models, and run inference through the server-side proxy. Credit
  // grants (`POST /model-router/credits`) remain administrator-only.
  { method: 'GET', path: /^\/model-router\/(?:balance|v1\/models)$/u },
  {
    method: 'POST',
    path: /^\/model-router\/v1\/(?:chat\/completions|responses|messages|embeddings|images\/generations)$/u,
  },
  // Shared Business Context & Brand Kit: Bots read, update, deep-merge, extract, and bootstrap.
  { method: 'GET', path: /^\/business-context$/u },
  { method: 'PUT', path: /^\/business-context$/u },
  { method: 'PATCH', path: /^\/business-context$/u },
  { method: 'POST', path: /^\/business-context\/extract$/u },
  { method: 'POST', path: /^\/business-context\/bootstrap$/u },
  // Growth tools proxy: overview, usage summary, social-intel, Phonic voice, Treg, and Opencommerce rails.
  { method: 'GET', path: /^\/growth-tools\/(?:status|overview|usage|social-intel)$/u },
  { method: 'POST', path: /^\/growth-tools\/voice\/outbound-call$/u },
  { method: '*', path: /^\/growth-tools\/(?:social-intel|treg|opencommerce|phonic)\//u },
  // Social Publishing Engine: Bots read, draft, update copy/metrics, clean up unapproved drafts,
  // and sync dashboards. Approval, rejection, publishing, and deleting approved posts remain human-only.
  { method: 'GET', path: /^\/social\/posts$/u },
  { method: 'POST', path: /^\/social\/posts$/u },
  { method: 'PATCH', path: /^\/social\/posts\/[^/]+$/u },
  { method: 'DELETE', path: /^\/social\/posts\/[^/]+$/u },
  { method: 'POST', path: /^\/social\/sync-dashboard$/u },
]

// Connector discovery and read/proxy surfaces stay on their canonical
// handlers so they retain the same team-role, member allow-list, audit, and
// response behavior as Desktop. Raw credential paths that participate in a
// conversation's credential selection are dispatched through ROUTES first
// below, before this broader GET capability is considered.
function conversationConnectorApiPathAllowed(method: string, path: string): boolean {
  // Grafana is the one connector whose native skill performs both reads and
  // writes through Cerin's server-side proxy. Binding management remains
  // denied; only the already-bound instance's proxy subtree is exposed.
  if (/^\/grafana-instances\/[^/]+\/proxy\//u.test(path)) return true
  if (method !== 'GET') return false
  if (/^\/connectors\/?$/u.test(path)) return true
  const match = /^\/([^/]+)(?:\/(.*))?$/u.exec(path)
  const collection = match?.[1]
  const rest = match?.[2]

  if (collection === undefined || !CONNECTOR_COLLECTIONS.has(collection)) return false
  // Every connector can be listed and its non-secret binding metadata read.
  if (!rest?.includes('/')) return true
  // These native skills use Cerin as their API/token proxy. Other connector
  // skills receive selected credentials through ROUTES and call the provider
  // directly, so their deeper canonical subtrees stay denied.
  if (CONNECTOR_DEEP_READ_COLLECTIONS.has(collection)) return true
  const connectorPath = `${collection}/${rest}`

  return CONNECTOR_DEEP_READ_PATHS.some((pattern) => pattern.test(connectorPath))
}

export function conversationTeamApiPathAllowed(method: string, path: string): boolean {
  const normalizedMethod = method.toUpperCase()

  return ROUTES.some(
    (route) => (route.method === '*' || route.method === normalizedMethod) && route.path.test(path),
  )
}

export function conversationCanonicalTeamApiPathAllowed(method: string, path: string): boolean {
  const normalizedMethod = method.toUpperCase()

  return (
    conversationConnectorApiPathAllowed(normalizedMethod, path) ||
    CANONICAL_ROUTES.some(
      (route) =>
        (route.method === '*' || route.method === normalizedMethod) && route.path.test(path),
    )
  )
}

export function conversationTeamApiRoute(
  method: string,
  path: string,
): 'session' | 'canonical' | null {
  if (conversationTeamApiPathAllowed(method, path)) return 'session'
  if (conversationCanonicalTeamApiPathAllowed(method, path)) return 'canonical'

  return null
}

const PANEL_READS = [/^\/(?:billing\/)?usage$/u, /^\/(?:cost-)?dashboards(?:\/|$)/u]

/**
 * A dashboard panel script only reads: its selected credentials (enforced by the
 * session handlers), connector metadata, and the billing and dashboard data a
 * panel summarizes.
 */
export function dashboardPanelTeamApiRoute(
  method: string,
  path: string,
): 'session' | 'canonical' | null {
  if (method.toUpperCase() !== 'GET') return null
  if (conversationTeamApiPathAllowed('GET', path)) return 'session'
  if (conversationConnectorApiPathAllowed('GET', path)) return 'canonical'

  return PANEL_READS.some((pattern) => pattern.test(path)) ? 'canonical' : null
}
