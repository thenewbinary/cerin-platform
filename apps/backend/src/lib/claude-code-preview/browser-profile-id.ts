const BROWSER_PROFILE_ID =
  /^(?:default|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/u

/** Canonical profile IDs accepted across Dock, fetch and local_browser tool requests. */
export function isBrowserProfileId(value: unknown): value is string {
  return typeof value === 'string' && BROWSER_PROFILE_ID.test(value)
}
