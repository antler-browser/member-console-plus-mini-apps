/**
 * The Cloudflare side of Pocket ID: a Worker bound to POCKET_ID_HOST as a Custom
 * Domain, forwarding to the Railway service (proxy/worker.ts). Cloudflare creates the
 * DNS record and certificate; the hostname's zone must exist in your Cloudflare account.
 *
 *   pnpm deploy:proxy   (reads apps/console/.env for ALCHEMY_STATE_TOKEN and ALCHEMY_STAGE)
 *
 * Pocket ID itself is defined in .railway/railway.ts.
 */

import alchemy from 'alchemy'
import { Worker } from 'alchemy/cloudflare'
import { CloudflareStateStore } from 'alchemy/state'

// Must match POCKET_ID_HOST in .railway/railway.ts and POCKET_ID_ISSUER in
// apps/console/alchemy.run.ts. Passkeys are bound to it: never change it once members
// have signed up.
const POCKET_ID_HOST = 'id.your-domain.example'

// Pocket ID's Railway service domain (`railway domain --service pocket-id`). Not a
// secret, but anyone who has it reaches Pocket ID without passing through this
// Worker; passkeys still only work on POCKET_ID_HOST.
const UPSTREAM_ORIGIN = 'https://REPLACE_WITH_RAILWAY_DOMAIN.up.railway.app'

const missing = [
  POCKET_ID_HOST.includes('your-domain.example') && 'POCKET_ID_HOST (the hostname Pocket ID is served at)',
  UPSTREAM_ORIGIN.includes('REPLACE_WITH') && 'UPSTREAM_ORIGIN (`railway domain --service pocket-id`)',
].filter(Boolean)
if (missing.length > 0) {
  throw new Error(`Set these in infra/pocket-id/alchemy.run.ts before deploying:\n  - ${missing.join('\n  - ')}`)
}

const app = await alchemy('console-and-mini-apps-template-pocket-id', {
  stateStore: (scope) => new CloudflareStateStore(scope),
})

export const proxy = await Worker('proxy', {
  name: `${app.name}-proxy-${app.stage}`,
  entrypoint: './proxy/worker.ts',
  compatibilityDate: '2025-01-01',
  bindings: { UPSTREAM_ORIGIN },
  domains: [POCKET_ID_HOST],
  // No *.workers.dev address: Pocket ID is only meant to be reached at POCKET_ID_HOST.
  url: false,
})

await app.finalize()

console.log(`✅ Pocket ID served at https://${POCKET_ID_HOST} by ${proxy.name}`)
