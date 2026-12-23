import { fill, stringsFor, type Lang } from "@/lib/i18n";

// "Add to calendar" for clients: an .ics file (Apple Calendar, Outlook, and
// the attachment on the confirmation email) and a Google Calendar link. The
// calendar's own alarm then reminds the client an hour before, which also
// covers clients who booked with only a phone number.

export const CALENDAR_ALARM_MINUTES = 60;

export type CalendarEvent = {
  uid: string;
  startsAt: Date;
  endsAt: Date;
  title: string;
  description: string;
  location?: string | null;
  cancelled?: boolean;
};

/** 20261228T093000Z */
function icsTime(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Escapes TEXT values (RFC 5545 3.3.11). */
function icsText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Folds a content line at 75 octets, never inside a UTF-8 character (RFC 5545 3.1). */
function fold(line: string) {
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > (parts.length === 0 ? 75 : 74)) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export function buildIcs(event: CalendarEvent, now = new Date()) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//BookSlot//Booking//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.uid}`,
    `DTSTAMP:${icsTime(now)}`,
    `DTSTART:${icsTime(event.startsAt)}`,
    `DTEND:${icsTime(event.endsAt)}`,
    `SUMMARY:${icsText(event.title)}`,
    `DESCRIPTION:${icsText(event.description)}`,
    ...(event.location ? [`LOCATION:${icsText(event.location)}`] : []),
    `STATUS:${event.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    ...(event.cancelled
      ? []
      : [
          "BEGIN:VALARM",
          "ACTION:DISPLAY",
          `DESCRIPTION:${icsText(event.title)}`,
          `TRIGGER:-PT${CALENDAR_ALARM_MINUTES}M`,
          "END:VALARM",
        ]),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function googleCalendarUrl(event: Pick<CalendarEvent, "startsAt" | "endsAt" | "title" | "description" | "location">) {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${icsTime(event.startsAt)}/${icsTime(event.endsAt)}`,
    details: event.description,
  });
  if (event.location) params.set("location", event.location);
  return `https://calendar.google.com/calendar/render?${params}`;
}

/** The event for one appointment, worded in the client's language. */
export function appointmentEvent({
  appointmentId,
  startsAt,
  endsAt,
  shopName,
  shopAddress,
  serviceName,
  staffName,
  cancelUrl,
  lang,
  cancelled = false,
}: {
  appointmentId: string;
  startsAt: Date;
  endsAt: Date;
  shopName: string;
  shopAddress?: string | null;
  serviceName: string;
  staffName?: string | null;
  cancelUrl: string;
  lang: Lang;
  cancelled?: boolean;
}): CalendarEvent {
  const t = stringsFor(lang).email;
  const service = staffName ? `${serviceName} ${fill(t.withStaff, { staff: staffName })}` : serviceName;
  return {
    uid: `${appointmentId}@bookslot`,
    startsAt,
    endsAt,
    title: `${serviceName} · ${shopName}`,
    description: `${service}\n${t.cancelLink}: ${cancelUrl}`,
    location: shopAddress,
    cancelled,
  };
}

/** Where the .ics for an appointment is served; the cancel token is the client's key, as in the cancel link. */
export function buildCalendarUrl(cancelToken: string) {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return `${base}/cancel/${cancelToken}/calendar.ics`;
}
