import { and, desc, eq, gte } from "drizzle-orm";
import { db } from "@/db";
import { appointments, webhookDeliveries } from "@/db/schema";
import { GET as getAppointment } from "@/app/api/v1/appointments/[id]/route";
import { DEMO_WEBHOOK_PATH, demoApiKey } from "@/lib/demo";
import { getDemoIntegration } from "@/lib/demo-integration";

// What /demo/dental shows after a test booking: the webhook BookSlot sent to
// the clinic's (demo) server, and the API call that server would make with
// its key. Only for the demo clinic, only for bookings from the last hour,
// and only for someone who has the appointment id (the browser that booked).

const RECENT_MS = 60 * 60_000;
const ID_PATTERN = /^appt_[A-Za-z0-9_-]{6,40}$/;

const noStore = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

export async function GET(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("appointment") ?? "";
  if (!ID_PATTERN.test(id)) return Response.json({ error: "Unknown appointment" }, { status: 404, headers: noStore });

  const demo = await getDemoIntegration();
  const key = demoApiKey();
  if (!demo || !key) return Response.json({ setUp: false }, { headers: noStore });

  const since = new Date(Date.now() - RECENT_MS);
  const [appointment] = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(and(eq(appointments.id, id), eq(appointments.shopId, demo.shop.id), gte(appointments.createdAt, since)))
    .limit(1);
  if (!appointment) return Response.json({ error: "Unknown appointment" }, { status: 404, headers: noStore });

  // The webhook, as BookSlot recorded sending it.
  const deliveries = await db
    .select()
    .from(webhookDeliveries)
    .where(
      and(
        eq(webhookDeliveries.endpointId, demo.endpoint.id),
        eq(webhookDeliveries.event, "appointment.created"),
        gte(webhookDeliveries.createdAt, since),
      ),
    )
    .orderBy(desc(webhookDeliveries.createdAt))
    .limit(50);
  const delivery = deliveries.find((d) => {
    try {
      return JSON.parse(d.payload)?.data?.appointment?.id === id;
    } catch {
      return false;
    }
  });

  // Once the webhook has arrived, the clinic's server fetches the appointment:
  // through the real /api/v1 handler, with the demo key.
  const apiPath = `/api/v1/appointments/${id}`;
  let api: { path: string; status: number; body: unknown } | null = null;
  if (delivery && delivery.status !== "pending") {
    const response = await getAppointment(
      new Request(new URL(apiPath, url.origin), { headers: { authorization: `Bearer ${key}` } }),
      { params: Promise.resolve({ id }) },
    );
    api = { path: apiPath, status: response.status, body: await response.json() };
  }

  return Response.json(
    {
      setUp: true,
      webhook: delivery
        ? {
            url: DEMO_WEBHOOK_PATH,
            event: delivery.event,
            status: delivery.status,
            attempts: delivery.attempts,
            statusCode: delivery.lastStatusCode,
            error: delivery.lastError,
            payload: JSON.parse(delivery.payload),
          }
        : null,
      api,
    },
    { headers: noStore },
  );
}
