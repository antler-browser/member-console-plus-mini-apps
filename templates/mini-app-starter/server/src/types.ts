/**
 * Cloudflare Workers environment bindings
 */
export interface Env {
  // D1 Database binding
  DB: D1Database

  // Durable Object namespace for real-time WebSocket broadcasting
  DURABLE_OBJECT: DurableObjectNamespace

  // Static assets binding — the worker proxies non-API requests to it with the
  // /__SLUG__ prefix stripped (asset keys are dist-root-relative)
  ASSETS: Fetcher

  // The production origin (e.g. https://example.com). Bound only once it is a real
  // domain; unset in dev. Requests that change data must come from it.
  ALLOWED_PRODUCTION_ORIGIN?: string

  // Ed25519 public key (base64url) that verifies the session cookie set by the host
  // console. The same value in every app on the domain (verified by packages/auth).
  SESSION_PUBLIC_KEY: string

  // Pocket ID group whose members are operators of the whole site, and so admins of
  // this app too. Defaults to `admins`.
  ADMIN_GROUP?: string

  // Optional: only members of this Pocket ID group may use the app at all.
  // Unset means every signed-in member can.
  REQUIRED_GROUP?: string

  // Example runtime secret (see docs/secrets.md for the full add-a-secret pattern).
  // Dev: plain string from `.env` via [secrets] required in wrangler.toml.
  // Prod: Worker secret bound via alchemy.secret.env in alchemy.run.ts.
  // MY_SECRET?: string
}
