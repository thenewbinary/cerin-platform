/**
 * Stands in for `@openuidev/devtools` (aliased in vite.config.ts). OpenUI's
 * development bootstrap imports it and would otherwise load its widget from a
 * CDN; this mounts nothing, so no remote script runs even under `bun run dev`.
 */
export function OpenUIDevtools(): null {
  return null
}
