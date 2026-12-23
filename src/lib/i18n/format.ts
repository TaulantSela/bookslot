import { formatInTimeZone } from "date-fns-tz";
import { mk as mkDates, sq as sqDates } from "date-fns/locale";
import { formatAppointmentRange } from "@/lib/slots";
import { fill, stringsFor, type Lang } from "./index";

// Dates, durations and waits in a client's language. Server-side only: the
// date-fns locales stay out of the widget's bundle, and the widget's first
// render matches hydration because labels arrive already formatted.

const DATE_LOCALES = { mk: mkDates, sq: sqDates } as const;

/** "Mon, 28 Dec 2026 · 10:30–11:00", "пон, 28 дек 2026 · 10:30–11:00", "hën, 28 dhj 2026 · 10:30–11:00". */
export function formatWhen(startsAt: Date, endsAt: Date, timezone: string, lang: Lang) {
  if (lang === "en") return formatAppointmentRange(startsAt, endsAt, timezone);
  let date = formatInTimeZone(startsAt, timezone, "EEE, d MMM yyyy", { locale: DATE_LOCALES[lang] });
  // Albanian writes day and month names in lowercase; date-fns capitalises them.
  if (lang === "sq") date = date.toLowerCase();
  const start = formatInTimeZone(startsAt, timezone, "HH:mm");
  const end = formatInTimeZone(endsAt, timezone, "HH:mm");
  return `${date} · ${start}–${end}`;
}

/** "45 min", "1 h 30 min", "2 days", in `lang` (same output as formatMinutes in English). */
export function formatDuration(total: number, lang: Lang) {
  const units = stringsFor(lang).units;
  if (total > 0 && total % 10080 === 0) {
    const weeks = total / 10080;
    return weeks === 1 ? units.week : fill(units.weeks, { n: weeks });
  }
  if (total > 0 && total % 1440 === 0) {
    const days = total / 1440;
    return days === 1 ? units.day : fill(units.days, { n: days });
  }
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) return fill(units.minutes, { n: minutes });
  return minutes === 0 ? fill(units.hours, { n: hours }) : fill(units.hoursMinutes, { h: hours, m: minutes });
}

/** "45 seconds", "3 minutes": how long until a rate limit lets someone try again. */
export function formatWait(seconds: number, lang: Lang) {
  const units = stringsFor(lang).units;
  if (seconds < 60) return seconds === 1 ? units.second : fill(units.seconds, { n: seconds });
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? units.minute : fill(units.minutesLong, { n: minutes });
}
