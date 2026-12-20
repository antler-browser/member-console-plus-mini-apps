/**
 * Serves Pocket ID at its own hostname (POCKET_ID_HOST in ../alchemy.run.ts) by forwarding every request to its
 * Railway address. Railway's Free plan allows no custom domain, so the hostname lives
 * on Cloudflare instead.
 *
 * Pocket ID builds every URL, cookie and passkey check from its APP_URL
 * (https://<POCKET_ID_HOST>), so nothing in a response needs rewriting: the proxy only
 * swaps the upstream host and passes the client's IP along.
 */

interface Env {
  /** Pocket ID's Railway service domain, e.g. https://pocket-id-production-xxxx.up.railway.app */
  UPSTREAM_ORIGIN: string
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const upstream = new URL(url.pathname + url.search, env.UPSTREAM_ORIGIN)

    const headers = new Headers(request.headers)
    // fetch() sets Host from the upstream URL. Pocket ID runs with TRUST_PROXY, so it
    // reads the member's IP (audit log, rate limits) from these.
    const clientIp = request.headers.get('CF-Connecting-IP')
    if (clientIp) headers.set('X-Forwarded-For', clientIp)
    headers.set('X-Forwarded-Proto', 'https')
    headers.set('X-Forwarded-Host', url.host)

    return fetch(upstream, {
      method: request.method,
      headers,
      body: request.body,
      // Pass Pocket ID's redirects (OIDC /authorize → callback) to the browser as-is.
      redirect: 'manual',
    })
  },
}
