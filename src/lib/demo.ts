import { createHmac } from "node:crypto";

// The live API + webhook demo on /demo/dental. The Pro example clinic
// (scripts/seed-examples.ts) has an API key and a webhook pointing at
// /api/demo/webhook, a receiver inside BookSlot standing in for the clinic's
// own server. After a test booking the page shows the signed webhook and the
// API call the clinic's server would make. No database imports here: the seed
// script uses this file too (the lookup is in demo-integration.ts).

export const DEMO_PRO_SLUG = "bright-smile-dental";
export const DEMO_WEBHOOK_PATH = "/api/demo/webhook";
export const DEMO_KEY_NAME = "Live demo (/demo/dental)";

/** Used only in local development without AUTH_SECRET, like DEV_ONLY_SECRET in src/lib/auth.ts. */
const DEV_ONLY_DEMO_SECRET = "bookslot-dev-only-demo-secret";

/**
 * The demo clinic's API key, derived from AUTH_SECRET so the server can use
 * it without storing it anywhere (only its hash is in api_keys, like any
 * key). The seed script derives the same key. Null in production without
 * AUTH_SECRET.
 */
export function demoApiKey(secret = process.env.AUTH_SECRET) {
  const value = secret || (process.env.NODE_ENV === "production" ? null : DEV_ONLY_DEMO_SECRET);
  if (!value) return null;
  return "bsk_" + createHmac("sha256", value).update("bookslot:demo-api-key").digest("base64url").slice(0, 40);
}
