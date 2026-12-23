import { eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";

// Fixed-window counters in the database (the design Libretto and Komshi
// use). Each hit is one atomic INSERT … ON CONFLICT … RETURNING, so requests
// served by different instances at the same moment can't both slip through
// between a read and a write.

export type RateLimit = { limit: number; windowMs: number };

export const LIMITS = {
  /** Public API calls per shop, all of its keys together. */
  api: { limit: 120, windowMs: 60_000 },
  /** Bookings sent from one address to one shop (widget and booking page). */
  booking: { limit: 10, windowMs: 60 * 60_000 },
  /** Sign-in attempts, counted per address and per email address. */
  login: { limit: 10, windowMs: 15 * 60_000 },
  /** New accounts per address. */
  register: { limit: 5, windowMs: 60 * 60_000 },
} as const satisfies Record<string, RateLimit>;

export type RateLimitResult = {
  ok: boolean;
  limit: number;
  /** Hits left in the current window. */
  remaining: number;
  /** Seconds until the window resets, at least 1. */
  resetSeconds: number;
};

/** Expired counters are deleted now and then, so the table stays small whatever is thrown at it. */
async function pruneSometimes(now: number) {
  if (Math.random() < 0.02) await db.delete(rateLimits).where(lt(rateLimits.resetAt, now));
}

/** Counts one hit for `key` and says whether it is within `limit` per `windowMs`. */
export async function hit(key: string, { limit, windowMs }: RateLimit, now = Date.now()): Promise<RateLimitResult> {
  await pruneSometimes(now);
  const resetAt = now + windowMs;
  // In DO UPDATE, bare column names are the stored row; every SET reads the old values.
  const row = await db.get<{ count: number; reset_at: number }>(sql`
    INSERT INTO rate_limits (key, count, reset_at) VALUES (${key}, 1, ${resetAt})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN reset_at <= ${now} THEN 1 ELSE count + 1 END,
      reset_at = CASE WHEN reset_at <= ${now} THEN ${resetAt} ELSE reset_at END
    RETURNING count, reset_at
  `);
  const count = Number(row.count);
  return {
    ok: count <= limit,
    limit,
    remaining: Math.max(0, limit - count),
    resetSeconds: Math.max(1, Math.ceil((Number(row.reset_at) - now) / 1000)),
  };
}

/**
 * Seconds until `key` may try again, without counting a hit: 0 when it
 * hasn't used up its limit. For checks where only failures count (sign-in).
 */
export async function secondsUntilAllowed(key: string, { limit }: RateLimit, now = Date.now()) {
  const [row] = await db.select().from(rateLimits).where(eq(rateLimits.key, key)).limit(1);
  if (!row || row.resetAt <= now || row.count < limit) return 0;
  return Math.max(1, Math.ceil((row.resetAt - now) / 1000));
}

/** Standard headers for a limited response: RateLimit-* (IETF draft) and, once limited, Retry-After. */
export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    "RateLimit-Limit": String(result.limit),
    "RateLimit-Remaining": String(result.remaining),
    "RateLimit-Reset": String(result.resetSeconds),
  };
  if (!result.ok) headers["Retry-After"] = String(result.resetSeconds);
  return headers;
}

/** "3 minutes", for messages to people. */
export function waitText(seconds: number) {
  if (seconds < 60) return seconds === 1 ? "1 second" : `${seconds} seconds`;
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

// ---- Who is asking ------------------------------------------------------------

/**
 * The client's address. On Vercel `x-real-ip` is the true client address; in
 * `x-forwarded-for` only the rightmost entry was added by Vercel, the others
 * are whatever the caller sent.
 */
export function clientAddress(get: (name: string) => string | null | undefined) {
  const realIp = get("x-real-ip")?.trim();
  if (realIp) return ipBucket(realIp);
  const parts = (get("x-forwarded-for") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length ? ipBucket(parts[parts.length - 1]) : "unknown";
}

/**
 * The key an address is counted under. IPv6 users usually hold a whole /64
 * and can rotate through it, so an IPv6 address counts as its /64; IPv4 (and
 * IPv4-mapped IPv6) as the address itself.
 */
export function ipBucket(ip: string) {
  const value = ip.trim().toLowerCase().replace(/%.*$/, "").slice(0, 64);
  if (!value.includes(":")) return value;
  const mapped = /^(?:0{0,4}:){0,5}:?ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(value);
  if (mapped) return mapped[1];
  const halves = value.split("::");
  if (halves.length > 2) return value;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return value;
  const groups = [...head, ...Array<string>(missing).fill("0"), ...tail];
  if (groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return value;
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":")}::/64`;
}
