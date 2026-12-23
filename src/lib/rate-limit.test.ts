import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The counters run against a throwaway SQLite file with the real migrations.

let dir: string;
let limiter: typeof import("./rate-limit");

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "bookslot-rate-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
  process.env.DATABASE_AUTH_TOKEN = "";
  const { db } = await import("@/db");
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  limiter = await import("./rate-limit");
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const RULE = { limit: 3, windowMs: 60_000 };
const T0 = 1_900_000_000_000;

describe("hit", () => {
  it("allows up to the limit in a window, then refuses until it resets", async () => {
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await limiter.hit("t:window", RULE, T0 + i * 1000));
    expect(results.map((r) => r.ok)).toEqual([true, true, true, false]);
    expect(results.map((r) => r.remaining)).toEqual([2, 1, 0, 0]);
    // The window started with the first hit, so 57 s are left at T0 + 3 s.
    expect(results[3].resetSeconds).toBe(57);

    const fresh = await limiter.hit("t:window", RULE, T0 + 60_000);
    expect(fresh).toMatchObject({ ok: true, remaining: 2, resetSeconds: 60 });
  });

  it("counts keys separately", async () => {
    await limiter.hit("t:a", RULE, T0);
    await limiter.hit("t:a", RULE, T0);
    expect((await limiter.hit("t:b", RULE, T0)).remaining).toBe(2);
  });

  it("doesn't lose hits that arrive at the same moment", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => limiter.hit("t:burst", { limit: 5, windowMs: 60_000 }, T0)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(5);
  });
});

describe("secondsUntilAllowed", () => {
  it("reads the counter without counting", async () => {
    expect(await limiter.secondsUntilAllowed("t:peek", RULE, T0)).toBe(0);
    for (let i = 0; i < 3; i++) await limiter.hit("t:peek", RULE, T0);
    expect(await limiter.secondsUntilAllowed("t:peek", RULE, T0 + 10_000)).toBe(50);
    expect(await limiter.secondsUntilAllowed("t:peek", RULE, T0 + 10_000)).toBe(50);
    expect(await limiter.secondsUntilAllowed("t:peek", RULE, T0 + 60_000)).toBe(0);
  });
});

describe("headers and messages", () => {
  it("adds Retry-After only once limited", () => {
    expect(limiter.rateLimitHeaders({ ok: true, limit: 120, remaining: 7, resetSeconds: 30 })).toEqual({
      "RateLimit-Limit": "120",
      "RateLimit-Remaining": "7",
      "RateLimit-Reset": "30",
    });
    expect(limiter.rateLimitHeaders({ ok: false, limit: 120, remaining: 0, resetSeconds: 30 })).toMatchObject({
      "Retry-After": "30",
    });
  });

  it("says how long to wait", () => {
    expect(limiter.waitText(1)).toBe("1 second");
    expect(limiter.waitText(45)).toBe("45 seconds");
    expect(limiter.waitText(61)).toBe("2 minutes");
    expect(limiter.waitText(60)).toBe("1 minute");
  });
});

describe("client address", () => {
  const from = (headers: Record<string, string>) => limiter.clientAddress((name) => headers[name]);

  it("trusts x-real-ip, else only the last x-forwarded-for entry", () => {
    expect(from({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" })).toBe("203.0.113.7");
    expect(from({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" })).toBe("203.0.113.9");
    expect(from({})).toBe("unknown");
  });

  it("counts IPv6 addresses by their /64 and unwraps IPv4-mapped ones", () => {
    expect(limiter.ipBucket("2001:db8:abcd:12:1:2:3:4")).toBe("2001:db8:abcd:12::/64");
    expect(limiter.ipBucket("2001:db8:abcd:12::99")).toBe("2001:db8:abcd:12::/64");
    expect(limiter.ipBucket("::ffff:198.51.100.4")).toBe("198.51.100.4");
    expect(limiter.ipBucket("198.51.100.4")).toBe("198.51.100.4");
  });
});
