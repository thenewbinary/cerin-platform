import { Hono } from 'hono'

import { readComposioToolkitLogo } from '@/lib/composio-logo'
import { isToolkitSlug } from '@/models'

export const connectorLogosRoutes = new Hono()

// Public like /avatars: <img> tags cannot attach a bearer token. Only slugs from
// Composio's authenticated toolkit catalog resolve to an upstream logo URL.
connectorLogosRoutes.get('/:toolkit', async (c) => {
  const toolkit = c.req.param('toolkit')

  if (!isToolkitSlug(toolkit)) return c.body(null, 404)
  const logo = await readComposioToolkitLogo(toolkit)

  if (!logo) return c.body(null, 404)

  return c.body(new Uint8Array(logo.bytes), 200, {
    'content-type': logo.contentType,
    'cache-control': 'public, max-age=86400',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox",
  })
})
