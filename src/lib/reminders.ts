import { fill, stringsFor, type Lang } from "@/lib/i18n";
import { formatWhen } from "@/lib/i18n/format";

// Reminders. Emails go out from the schedule in vercel.json (every 15
// minutes); clients without email get one from the shop's own phone, by SMS
// or WhatsApp, with the text already written (dashboard → Appointments).

const HOUR = 3_600_000;

/** Bookings made closer to the start than this get no reminder: the confirmation is enough. */
export const MIN_LEAD_FOR_REMINDER_HOURS = 2;

/**
 * When an appointment's reminder email is due, or null for none. Normally
 * `hoursBefore` the start; for a booking made inside that window, halfway
 * between booking and start rather than a few minutes after the confirmation.
 */
export function reminderDueAt(
  appointment: { startsAt: Date; createdAt: Date },
  hoursBefore: number,
): Date | null {
  const start = appointment.startsAt.getTime();
  const created = appointment.createdAt.getTime();
  const lead = start - created;
  if (lead < MIN_LEAD_FOR_REMINDER_HOURS * HOUR) return null;
  return new Date(Math.max(start - hoursBefore * HOUR, created + lead / 2));
}

/** The reminder text a shop sends from its phone, in the client's language. */
export function reminderText({
  customerName,
  shopName,
  serviceName,
  staffName,
  startsAt,
  endsAt,
  timezone,
  cancelUrl,
  lang,
}: {
  customerName: string;
  shopName: string;
  serviceName: string;
  staffName?: string | null;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  cancelUrl: string;
  lang: Lang;
}) {
  const t = stringsFor(lang).remind;
  return fill(staffName ? t.messageWithStaff : t.message, {
    name: customerName,
    shop: shopName,
    service: serviceName,
    staff: staffName ?? "",
    when: formatWhen(startsAt, endsAt, timezone, lang),
    url: cancelUrl,
  });
}

// Country calling codes for numbers typed the local way ("070 123 456").
// Only where the shop's timezone says which country; Kosovo shares
// Europe/Belgrade with Serbia, so its numbers need a + or 00.
const CALLING_CODES: Record<string, string> = {
  "Europe/Skopje": "389",
  "Europe/Tirane": "355",
};

/** "070 123 456" in a Skopje shop → "38970123456"; null when the country can't be told. */
export function internationalNumber(phone: string, timezone: string) {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 6) return null;
  if (trimmed.startsWith("+")) return digits;
  if (digits.startsWith("00")) return digits.slice(2);
  const code = CALLING_CODES[timezone];
  if (!code) return null;
  if (digits.startsWith(code)) return digits;
  if (digits.startsWith("0")) return code + digits.slice(1);
  return null;
}

/** Opens Messages on the shop's phone with the text filled in. "?&body=" works on iOS and Android. */
export function smsLink(phone: string, text: string) {
  return `sms:${phone.replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(text)}`;
}

/** Opens WhatsApp (app or web) on a chat with the text filled in; null without an international number. */
export function whatsappLink(phone: string, timezone: string, text: string) {
  const number = internationalNumber(phone, timezone);
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(text)}` : null;
}
