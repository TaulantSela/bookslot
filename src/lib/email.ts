import { Resend } from "resend";
import { buildIcs, googleCalendarUrl, type CalendarEvent } from "./calendar";
import { fill, stringsFor, toLang } from "./i18n";
import { formatWhen } from "./i18n/format";

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

const fromEmail =
  process.env.EMAIL_FROM ?? "BookSlot <onboarding@resend.dev>";

// Customer and shop names are user input. Escape everything interpolated into
// email HTML so nobody can inject links or markup into mail sent from our domain.
export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

type AppointmentEmail = {
  to: string;
  customerName: string;
  shopName: string;
  serviceName: string;
  /** Who it's with, in shops with staff. */
  staffName?: string | null;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  cancelUrl: string;
  /** The language the client booked in. */
  language?: string | null;
  /** "Add to calendar" links, and the .ics attached (confirmations). */
  calendar?: { event: CalendarEvent; icsUrl: string };
};

/**
 * Fills a translated template into HTML: the template's own text is escaped,
 * and each placeholder takes an HTML snippet the caller already escaped.
 */
function fillHtml(template: string, html: Record<string, string>) {
  return template
    .split(/(\{\w+\})/)
    .map((part) => {
      const key = /^\{(\w+)\}$/.exec(part)?.[1];
      return key && Object.prototype.hasOwnProperty.call(html, key) ? html[key] : escapeHtml(part);
    })
    .join("");
}

function appointmentEmail(kind: "confirmed" | "reminder", email: AppointmentEmail) {
  const lang = toLang(email.language, "en");
  const t = stringsFor(lang).email;
  const heading = kind === "confirmed" ? t.confirmedHeading : t.reminderHeading;
  const intro = fillHtml(kind === "confirmed" ? t.confirmedIntro : t.reminderIntro, {
    name: escapeHtml(email.customerName),
    shop: `<strong>${escapeHtml(email.shopName)}</strong>`,
  });
  const cancelPrompt = kind === "confirmed" ? t.confirmedCancelPrompt : t.reminderCancelPrompt;
  const withStaff = email.staffName ? ` ${escapeHtml(fill(t.withStaff, { staff: email.staffName }))}` : "";
  const when = formatWhen(email.startsAt, email.endsAt, email.timezone, lang);
  const calendar = email.calendar
    ? `<p>${escapeHtml(t.addToCalendar)} <a href="${escapeHtml(googleCalendarUrl(email.calendar.event))}">${escapeHtml(
        t.googleCalendar,
      )}</a> · <a href="${escapeHtml(email.calendar.icsUrl)}">${escapeHtml(t.appleCalendar)}</a></p>`
    : "";

  const html = `
    <div lang="${lang}" style="font-family: system-ui, sans-serif; max-width: 480px;">
      <h2 style="margin: 0 0 8px;">${escapeHtml(heading)}</h2>
      <p>${intro}</p>
      <p style="background:#f4f4f5;padding:16px;border-radius:8px;">
        <strong>${escapeHtml(email.serviceName)}</strong>${withStaff}<br/>
        ${escapeHtml(when)}
      </p>
      ${calendar}
      <p>${escapeHtml(cancelPrompt)} <a href="${escapeHtml(email.cancelUrl)}">${escapeHtml(t.cancelLink)}</a></p>
    </div>
  `;
  const subject = fill(kind === "confirmed" ? t.confirmedSubject : t.reminderSubject, {
    service: email.serviceName,
    shop: email.shopName,
  });
  return { subject, html };
}

export async function sendBookingConfirmation(email: AppointmentEmail) {
  // The .ics makes Gmail, Apple Mail and Outlook offer "Add to calendar" themselves.
  const attachments = email.calendar
    ? [{ filename: "appointment.ics", content: buildIcs(email.calendar.event), contentType: "text/calendar" }]
    : undefined;
  return sendEmail({ to: email.to, ...appointmentEmail("confirmed", email), attachments });
}

export async function sendReminderEmail(email: AppointmentEmail) {
  return sendEmail({ to: email.to, ...appointmentEmail("reminder", email) });
}

/** The subject and HTML of an appointment email, for tests and previews. */
export const renderAppointmentEmail = appointmentEmail;

async function sendEmail({
  to,
  subject,
  html,
  attachments,
}: {
  to: string;
  subject: string;
  html: string;
  attachments?: { filename: string; content: string; contentType: string }[];
}) {
  if (!resend) {
    console.log("[email:dev]", { to, subject });
    return { ok: true as const, dev: true };
  }

  const { error } = await resend.emails.send({ from: fromEmail, to, subject, html, attachments });
  if (error) {
    console.error("[email:error]", error);
    return { ok: false as const, error: error.message };
  }
  return { ok: true as const };
}

export function buildCancelUrl(cancelToken: string) {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return `${base}/cancel/${cancelToken}`;
}

export function buildBookingUrl(slug: string) {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return `${base}/book/${slug}`;
}

/** Where the free-plan "Powered by BookSlot" badge links, tagged with the shop. */
export function buildBadgeUrl(slug: string) {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return `${base}/?ref=${encodeURIComponent(slug)}`;
}

export function buildEmbedUrl(slug: string) {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return `${base}/embed/${slug}`;
}
