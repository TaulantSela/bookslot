import { and, eq, gte, isNull, lte } from "drizzle-orm";
import { addHours } from "date-fns";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { appointments, services, shops, staff } from "@/db/schema";
import { buildCancelUrl, sendReminderEmail } from "@/lib/email";
import { reminderDueAt } from "@/lib/reminders";
import { retryDueDeliveries } from "@/lib/webhooks";

// Runs every 15 minutes (the "reminders" schedule in vercel.json; Vercel
// Schedules on Hobby run at most every 15 minutes, with up to 15 minutes of
// jitter), so a reminder goes out within about half an hour of its time.
// Shops can ask for reminders up to 168 hours ahead (Settings).
const MAX_REMINDER_HOURS = 168;

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  // Fail closed: without a configured secret the endpoint is only open in
  // local development, never in production.
  if (!cronSecret) {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { error: "CRON_SECRET is not configured" },
        { status: 500 },
      );
    }
  } else if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const windowEnd = addHours(now, MAX_REMINDER_HOURS);

  const pending = await db
    .select({
      appointment: appointments,
      shop: shops,
      service: services,
      staffName: staff.name,
    })
    .from(appointments)
    .innerJoin(shops, eq(appointments.shopId, shops.id))
    .innerJoin(services, eq(appointments.serviceId, services.id))
    .leftJoin(staff, eq(appointments.staffId, staff.id))
    .where(
      and(
        eq(appointments.status, "confirmed"),
        isNull(appointments.reminderSentAt),
        gte(appointments.startsAt, now),
        lte(appointments.startsAt, windowEnd),
      ),
    );

  let sent = 0;

  for (const row of pending) {
    if (!row.appointment.customerEmail) continue;
    const dueAt = reminderDueAt(row.appointment, row.shop.reminderHoursBefore);
    if (!dueAt || now < dueAt) continue;

    const result = await sendReminderEmail({
      to: row.appointment.customerEmail,
      customerName: row.appointment.customerName,
      shopName: row.shop.name,
      serviceName: row.service.name,
      staffName: row.staffName,
      startsAt: row.appointment.startsAt,
      endsAt: row.appointment.endsAt,
      timezone: row.shop.timezone,
      cancelUrl: buildCancelUrl(row.appointment.cancelToken),
      language: row.appointment.language,
    });

    if (result.ok) {
      await db
        .update(appointments)
        .set({ reminderSentAt: new Date() })
        .where(eq(appointments.id, row.appointment.id));
      sent++;
    }
  }

  // Each run also retries webhook deliveries that are due (retries also
  // happen when the shop's next event is sent).
  const webhookRetries = await retryDueDeliveries({ limit: 200 });

  return NextResponse.json({ checked: pending.length, sent, webhookRetries });
}
