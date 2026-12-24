import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Sign-up runs against a throwaway SQLite file with the real migrations.
// Next's request helpers are stubbed: one client address, no cookie jar.

const redirect = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect }));

let dir: string;
let db: typeof import("@/db").db;
let schema: typeof import("@/db/schema");
let actions: typeof import("./actions");

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "bookslot-signup-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
  process.env.DATABASE_AUTH_TOKEN = "";
  ({ db } = await import("@/db"));
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  schema = await import("@/db/schema");
  actions = await import("./actions");
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("registerAction", () => {
  // The owner picks the clients' language in Settings; sign-up never guesses it.
  it.each([
    ["Europe/Skopje", "skopje@example.com"],
    ["Europe/Tirane", "tirane@example.com"],
  ])("starts a shop in %s in English", async (timezone, email) => {
    const form = new FormData();
    form.set("name", "Ana Petrovska");
    form.set("email", email);
    form.set("password", "correct-horse-battery");
    form.set("shopName", `Salon ${timezone}`);
    form.set("timezone", timezone);

    await actions.registerAction({}, form);
    expect(redirect).toHaveBeenLastCalledWith("/dashboard");

    const [shop] = await db.select().from(schema.shops).where(eq(schema.shops.timezone, timezone));
    expect(shop.language).toBe("en");

    const starters = await db
      .select({ name: schema.services.name })
      .from(schema.services)
      .where(eq(schema.services.shopId, shop.id));
    expect(starters.map((s) => s.name).sort()).toEqual(["Extended appointment", "Standard appointment"]);
  });
});
