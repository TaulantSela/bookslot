import { getAppointmentByCancelToken } from "@/lib/booking";
import { appointmentEvent, buildIcs } from "@/lib/calendar";
import { buildCancelUrl } from "@/lib/email";
import { toLang } from "@/lib/i18n";

// The client's appointment as an .ics file, for "Add to calendar". Keyed by
// the cancel token, like the cancel link next to it. A cancelled appointment
// comes back as a cancelled event, so calendars that re-import it update.
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await getAppointmentByCancelToken(token);
  if (!row) return new Response("Not found", { status: 404 });

  const { appointment } = row;
  const ics = buildIcs(
    appointmentEvent({
      appointmentId: appointment.id,
      startsAt: appointment.startsAt,
      endsAt: appointment.endsAt,
      shopName: row.shopName,
      shopAddress: row.shopAddress,
      serviceName: row.serviceName,
      staffName: row.staffName,
      cancelUrl: buildCancelUrl(token),
      lang: toLang(appointment.language, toLang(row.shopLanguage, "en")),
      cancelled: appointment.status === "cancelled",
    }),
  );

  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      // inline: iPhones then show the event with "Add to Calendar" instead of a download prompt.
      "Content-Disposition": 'inline; filename="appointment.ics"',
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
