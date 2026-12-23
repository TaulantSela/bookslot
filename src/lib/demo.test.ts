import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoApiKey } from "./demo";

// The live API + webhook demo on /demo/dental: the derived key, the receiver
// standing in for the clinic's server, and the activity endpoint the page
// polls. A local HTTP server forwards webhooks to the receiver route, so a
// booking goes through the same path as in production.

describe("demoApiKey", () => {
  it("derives a valid, stable key from the secret", () => {
    const key = demoApiKey("secret-one");
    expect(key).toMatch(/^bsk_[A-Za-z0-9_-]{40}$/);
    expect(demoApiKey("secret-one")).toBe(key);
    expect(demoApiKey("secret-two")).not.toBe(key);
  });

  it("has no key in production without AUTH_SECRET", () => {
    const env = process.env as Record<string, string | undefined>;
    const before = env.NODE_ENV;
    env.NODE_ENV = "production";
    try {
      expect(demoApiKey("")).toBeNull();
    } finally {
      env.NODE_ENV = before;
    }
    expect(demoApiKey("")).toMatch(/^bsk_/);
  });
});

let dir: string;
let server: Server;
let db: typeof import("@/db").db;
let schema: typeof import("@/db/schema");
let receiver: typeof import("@/app/api/demo/webhook/route");
let activity: typeof import("@/app/api/demo/activity/route");
let appointments: typeof import("@/app/api/v1/appointments/route");
let signPayload: typeof import("./webhooks").signPayload;

const SECRET = "whsec_demo_test";
const MONDAY = "2030-04-01";
const noParams = { params: Promise.resolve({}) } as never;

function activityFor(id: string) {
  return activity.GET(new Request(`http://localhost/api/demo/activity?appointment=${id}`));
}

function book(time: string, key = demoApiKey()!) {
  return appointments.POST(
    new Request("http://localhost/api/v1/appointments", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ service: "svc_demo", date: MONDAY, time, customer: { name: "Elena", phone: "070111222" } }),
    }),
    noParams,
  );
}

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "bookslot-demo-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
  process.env.DATABASE_AUTH_TOKEN = "";

  ({ db } = await import("@/db"));
  schema = await import("@/db/schema");
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  receiver = await import("@/app/api/demo/webhook/route");
  activity = await import("@/app/api/demo/activity/route");
  appointments = await import("@/app/api/v1/appointments/route");
  ({ signPayload } = await import("./webhooks"));
  const { hashApiKey } = await import("./api-keys");

  // Forwards to the receiver route, as Vercel would route the real request.
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", async () => {
      const response = await receiver.POST(
        new Request("http://localhost/api/demo/webhook", {
          method: "POST",
          headers: { "bookslot-signature": String(req.headers["bookslot-signature"] ?? "") },
          body,
        }),
      );
      res.statusCode = response.status;
      res.end(await response.text());
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  const now = new Date();
  await db.insert(schema.users).values({ id: "usr_demo", email: "demo@example.com", passwordHash: "x", name: "Owner", createdAt: now });
  for (const [id, slug] of [["shop_demo", "bright-smile-dental"], ["shop_other", "other-clinic"]]) {
    await db.insert(schema.shops).values({
      id,
      userId: "usr_demo",
      slug,
      name: slug,
      timezone: "Europe/Skopje",
      plan: "pro",
      maxAdvanceDays: 36_500,
      createdAt: now,
    });
  }
  await db.insert(schema.services).values({ id: "svc_demo", shopId: "shop_demo", name: "Check-up", durationMinutes: 30 });
  await db.insert(schema.workingHours).values({ id: "wh_demo", shopId: "shop_demo", dayOfWeek: 1, startTime: "09:00", endTime: "12:00" });
  const key = demoApiKey()!;
  await db.insert(schema.apiKeys).values({ id: "key_demo", shopId: "shop_demo", name: "demo", prefix: key.slice(0, 10), hash: hashApiKey(key), createdAt: now });

  // Before the webhook exists the demo counts as not set up.
  expect((await receiver.POST(new Request("http://localhost/api/demo/webhook", { method: "POST", body: "{}" }))).status).toBe(404);

  await db.insert(schema.webhookEndpoints).values({
    id: "whe_demo",
    shopId: "shop_demo",
    url: `http://127.0.0.1:${port}/api/demo/webhook`,
    secret: SECRET,
    events: ["appointment.created"],
    createdAt: now,
  });
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(dir, { recursive: true, force: true });
});

describe("demo webhook receiver", () => {
  it("accepts only correctly signed webhooks", async () => {
    const body = JSON.stringify({ id: "evt_x", type: "ping" });
    const post = (signature: string) =>
      receiver.POST(new Request("http://localhost/api/demo/webhook", { method: "POST", headers: { "bookslot-signature": signature }, body }));

    const good = await post(signPayload(SECRET, body));
    expect(good.status).toBe(200);
    expect(await good.json()).toEqual({ received: true, verified: true });
    expect((await post(signPayload("whsec_wrong", body))).status).toBe(401);
    expect((await post("")).status).toBe(401);
  });
});

describe("demo activity", () => {
  it("shows the delivered webhook and the API call for a fresh booking", async () => {
    const response = await book("09:00");
    expect(response.status).toBe(201);
    const { id } = await response.json();

    const result = await activityFor(id);
    expect(result.headers.get("cache-control")).toBe("no-store");
    const body = await result.json();
    expect(body.setUp).toBe(true);
    expect(body.webhook).toMatchObject({
      url: "/api/demo/webhook",
      event: "appointment.created",
      status: "succeeded",
      attempts: 1,
      statusCode: 200,
      error: null,
      payload: { type: "appointment.created", data: { appointment: { id, status: "confirmed" } } },
    });
    expect(body.api).toMatchObject({
      path: `/api/v1/appointments/${id}`,
      status: 200,
      body: { id, service: { id: "svc_demo", name: "Check-up" }, customer: { name: "Elena" } },
    });
  });

  it("waits for the webhook before calling the API", async () => {
    const { id } = await (await book("09:30")).json();
    await db.update(schema.webhookDeliveries).set({ status: "pending", attempts: 0 });
    const body = await (await activityFor(id)).json();
    expect(body.webhook).toMatchObject({ status: "pending", attempts: 0 });
    expect(body.api).toBeNull();
  });

  it("refuses bad ids, other shops' appointments and old bookings", async () => {
    expect((await activityFor("nope")).status).toBe(404);
    expect((await activityFor("appt_unknown123")).status).toBe(404);

    const now = new Date();
    await db.insert(schema.appointments).values([
      {
        id: "appt_other_shop",
        shopId: "shop_other",
        serviceId: "svc_demo",
        customerName: "X",
        customerPhone: "070000000",
        startsAt: new Date("2030-04-01T08:00:00Z"),
        endsAt: new Date("2030-04-01T08:30:00Z"),
        cancelToken: "tok_other",
        createdAt: now,
      },
      {
        id: "appt_old_booking",
        shopId: "shop_demo",
        serviceId: "svc_demo",
        customerName: "X",
        customerPhone: "070000000",
        startsAt: new Date("2030-04-01T09:00:00Z"),
        endsAt: new Date("2030-04-01T09:30:00Z"),
        cancelToken: "tok_old",
        createdAt: new Date(now.getTime() - 2 * 60 * 60_000),
      },
    ]);
    expect((await activityFor("appt_other_shop")).status).toBe(404);
    expect((await activityFor("appt_old_booking")).status).toBe(404);
  });
});
