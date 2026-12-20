/**
 * Cloudflare Workers environment bindings for the host (catch-all) Worker.
 *
 * The host serves the landing-grid SPA and is the sign-in broker for the whole domain:
 * it is the only OpenID Connect client of Pocket ID, and the only Worker holding the
 * key that signs session cookies. It has no database. The ASSETS binding is handled by
 * Alchemy's Worker `assets` config.
 *
 * It also has one service binding per mini app, named `APP_<SLUG>` (`APP_CHECK_IN` for
 * `check-in`), which the MCP gateway uses to reach the apps (mcp.ts). They are not
 * listed here: the gateway finds them by their prefix.
 */
export type Env = {
  /**
   * The production origin (e.g. https://example.com). Bound only once it is a real
   * domain; unset in dev. Used as the sign-in redirect base and for the CSRF check.
   */
  ALLOWED_PRODUCTION_ORIGIN?: string

  /** Ed25519 public key (base64url) that verifies session cookies. Same in every app. */
  SESSION_PUBLIC_KEY: string
  /**
   * Ed25519 private key (base64url) that signs session cookies. Console only. In dev the
   * committed dev key from wrangler.toml (or `.env.dev`); in prod a secret from `.env`.
   */
  SESSION_PRIVATE_KEY?: string

  /** Pocket ID base URL, e.g. https://id.example.com. */
  POCKET_ID_ISSUER?: string
  /**
   * OIDC client registered in Pocket ID for this site. In dev, a local Pocket ID's client
   * from `.env.dev` (unset means the made-up member); in prod, alchemy.run.ts + `.env`.
   */
  POCKET_ID_CLIENT_ID?: string
  POCKET_ID_CLIENT_SECRET?: string

  /**
   * Optional, comma-separated Pocket ID client IDs whose access tokens the MCP gateway
   * accepts even when they weren't issued for the gateway's own address. Only needed
   * for an MCP client that doesn't send the `resource` parameter (see mcp-auth.ts).
   */
  MCP_CLIENT_IDS?: string

  /** Pocket ID group whose members are site operators. Defaults to `admins`. */
  ADMIN_GROUP?: string

  /** Dev only: the browser-facing origin (Vite), since the Worker sits behind its proxy. */
  DEV_PUBLIC_ORIGIN?: string
  /** Dev only: `"true"` enables /api/auth/dev-login, which signs in a made-up member. */
  DEV_FAKE_LOGIN?: string
}
