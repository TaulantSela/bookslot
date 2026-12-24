"use server";

import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import {
  services,
  shops,
  users,
  workingHours,
} from "@/db/schema";
import {
  createSession,
  destroySession,
  getSession,
  getUserShop,
  hashPassword,
  verifyPassword,
  getUserByEmail,
} from "@/lib/auth";
import { setAppointmentStatus } from "@/lib/appointment-status";
import { appointmentEvent, buildCalendarUrl, googleCalendarUrl } from "@/lib/calendar";
import { createBooking, type BookingResult } from "@/lib/create-booking";
import { buildCancelUrl } from "@/lib/email";
import { emitAppointmentEvent } from "@/lib/webhooks";
import {
  firstIssue,
  refreshDashboard,
  requireOwnerShop,
  type ActionState,
} from "@/lib/dashboard";
import { MAX_EMBED_DOMAINS, parseEmbedDomains } from "@/lib/embed";
import { newId, slugify } from "@/lib/id";
import { fill, isLang, stringsFor, toLang } from "@/lib/i18n";
import { formatWait } from "@/lib/i18n/format";
import { LIMITS, clientAddress, hit, secondsUntilAllowed, waitText } from "@/lib/rate-limit";
import { guessCurrency } from "@/lib/regional";
import {
  bookingSchema,
  loginSchema,
  registerSchema,
  serviceSchema,
  shopSettingsSchema,
} from "@/lib/validation";

export type { ActionState };

export type { BookingResult };

export type BookingActionState = ActionState & {
  booking?: BookingResult;
  /** "Add to calendar" links for the client. Kept out of `booking`, which host pages receive. */
  calendar?: { google: string; ics: string };
};

/** The address the current request came from, for rate limits. */
async function requestAddress() {
  const requestHeaders = await headers();
  return clientAddress((name) => requestHeaders.get(name));
}

export async function registerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = registerSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
    shopName: formData.get("shopName"),
    timezone: formData.get("timezone") || undefined,
    currency: formData.get("currency") || undefined,
  });

  if (!parsed.success) {
    return { error: "Please check your details and try again." };
  }

  const signups = await hit(`register:${await requestAddress()}`, LIMITS.register);
  if (!signups.ok) {
    return { error: `Too many sign-ups from your network. Try again in ${waitText(signups.resetSeconds)}.` };
  }

  const { name, email, password, shopName } = parsed.data;
  const timezone = parsed.data.timezone ?? "Europe/Skopje";
  const currency = parsed.data.currency ?? guessCurrency(timezone);
  // Clients see English until the owner picks another language in Settings.
  const language = "en";

  const existing = await getUserByEmail(email);
  if (existing) {
    return { error: "An account with this email already exists." };
  }

  let slug = slugify(shopName) || "shop";
  const [existingSlug] = await db
    .select({ slug: shops.slug })
    .from(shops)
    .where(eq(shops.slug, slug))
    .limit(1);

  if (existingSlug) {
    slug = `${slug}-${newId().slice(0, 4).toLowerCase()}`;
  }

  const userId = newId("usr");
  const shopId = newId("shop");
  const now = new Date();

  await db.insert(users).values({
    id: userId,
    email: email.toLowerCase(),
    passwordHash: await hashPassword(password),
    name,
    createdAt: now,
  });

  await db.insert(shops).values({
    id: shopId,
    userId,
    slug,
    name: shopName,
    description: null,
    primaryColor: "#2563eb",
    timezone,
    currency,
    language,
    phone: null,
    address: null,
    reminderHoursBefore: 24,
    createdAt: now,
  });

  const names = stringsFor(language).defaults;
  const defaultServices = [
    { name: names.standardService, durationMinutes: 30, priceCents: 0 },
    { name: names.extendedService, durationMinutes: 60, priceCents: 0 },
  ];

  await db.insert(services).values(
    defaultServices.map((s, i) => ({
      id: newId("svc"),
      shopId,
      name: s.name,
      durationMinutes: s.durationMinutes,
      priceCents: s.priceCents,
      active: true,
      sortOrder: i,
    })),
  );

  const weekdays = [1, 2, 3, 4, 5];
  await db.insert(workingHours).values(
    weekdays.map((day) => ({
      id: newId("wh"),
      shopId,
      dayOfWeek: day,
      startTime: "09:00",
      endTime: "17:00",
    })),
  );

  await createSession({ userId, email: email.toLowerCase(), name });
  redirect("/dashboard");
}

export async function loginAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { error: "Invalid email or password." };
  }

  // Only failed attempts count, per address and per account, and both are
  // checked before the (slow) password hash runs.
  const keys = [
    `login:ip:${await requestAddress()}`,
    `login:email:${parsed.data.email.trim().toLowerCase()}`,
  ];
  const wait = Math.max(...(await Promise.all(keys.map((key) => secondsUntilAllowed(key, LIMITS.login)))));
  if (wait > 0) {
    return { error: `Too many failed sign-in attempts. Try again in ${waitText(wait)}.` };
  }

  const user = await getUserByEmail(parsed.data.email);
  if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
    await Promise.all(keys.map((key) => hit(key, LIMITS.login)));
    return { error: "Invalid email or password." };
  }

  await createSession({
    userId: user.id,
    email: user.email,
    name: user.name,
  });
  redirect("/dashboard");
}

export async function logoutAction() {
  await destroySession();
  redirect("/");
}

export async function createBookingAction(
  _prev: BookingActionState,
  formData: FormData,
): Promise<BookingActionState> {
  // The widget sends the language it is showing; messages come back in it.
  const requestedLang = formData.get("lang");
  const formLang = isLang(requestedLang) ? requestedLang : undefined;
  const parsed = bookingSchema.safeParse({
    shopSlug: formData.get("shopSlug"),
    serviceId: formData.get("serviceId"),
    staffId: formData.get("staffId") || undefined,
    date: formData.get("date"),
    time: formData.get("time"),
  });

  if (!parsed.success) {
    return { error: stringsFor(formLang ?? "en").errors.pickServiceDateTime };
  }

  const data = parsed.data;
  const [shop] = await db
    .select()
    .from(shops)
    .where(eq(shops.slug, data.shopSlug))
    .limit(1);

  if (!shop) return { error: stringsFor(formLang ?? "en").errors.shopNotFound };
  const lang = formLang ?? toLang(shop.language, "en");

  // Slows down anyone filling a shop's calendar with fake bookings.
  const attempts = await hit(`booking:${shop.id}:${await requestAddress()}`, LIMITS.booking);
  if (!attempts.ok) {
    const t = stringsFor(lang).errors;
    const wait = formatWait(attempts.resetSeconds, lang);
    return {
      error: shop.phone
        ? fill(t.tooManyBookingsCall, { wait, phone: shop.phone })
        : fill(t.tooManyBookings, { wait }),
    };
  }

  const result = await createBooking({
    shop,
    serviceId: data.serviceId,
    date: data.date,
    time: data.time,
    // Customers only pick staff when the shop lets them.
    staffId: shop.staffChoice === "choose" ? data.staffId : undefined,
    customer: {
      name: formData.get("customerName"),
      phone: formData.get("customerPhone"),
      email: formData.get("customerEmail"),
      notes: formData.get("notes"),
    },
    // Custom questions arrive as field_<key>.
    answers: Object.fromEntries(
      [...formData.entries()]
        .filter(([name]) => name.startsWith("field_"))
        .map(([name, value]) => [name.slice("field_".length), value]),
    ),
    language: lang,
  });

  if (!("booking" in result)) return { error: result.error };
  await emitAppointmentEvent(shop, "appointment.created", result.booking.appointmentId);

  const { booking } = result;
  const event = appointmentEvent({
    appointmentId: booking.appointmentId,
    startsAt: new Date(booking.startsAt),
    endsAt: new Date(booking.endsAt),
    shopName: shop.name,
    shopAddress: shop.address,
    serviceName: booking.serviceName,
    staffName: booking.staffName,
    cancelUrl: buildCancelUrl(result.cancelToken),
    lang,
  });

  // Returned rather than redirected, so the widget can confirm inline (the
  // customer stays inside the embed) and tell the host page about it.
  return { booking, calendar: { google: googleCalendarUrl(event), ics: buildCalendarUrl(result.cancelToken) } };
}

export async function saveEmbedDomainsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const shop = await requireOwnerShop();

  const { domains, invalid } = parseEmbedDomains(
    String(formData.get("domains") ?? ""),
  );

  if (invalid.length > 0) {
    return { error: `Not a valid domain: ${invalid.join(", ")}` };
  }
  if (domains.length > MAX_EMBED_DOMAINS) {
    return { error: `You can list up to ${MAX_EMBED_DOMAINS} domains.` };
  }

  await db
    .update(shops)
    .set({ embedDomains: domains.length ? domains : null })
    .where(eq(shops.id, shop.id));

  refreshDashboard();
  return {
    success: domains.length
      ? `Saved. Only ${domains.join(", ")} can embed your widget.`
      : "Saved. Any website can embed your widget.",
  };
}

export async function saveServiceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const shop = await requireOwnerShop();
  const parsed = serviceSchema.safeParse({
    name: formData.get("name"),
    durationMinutes: formData.get("durationMinutes"),
    price: formData.get("price"),
    bufferMinutes: formData.get("bufferMinutes"),
  });

  if (!parsed.success) {
    return {
      error: firstIssue(
        parsed.error,
        "Check the name, a duration of 5–480 minutes and a gap of 0–240 minutes.",
      ),
    };
  }

  // The form takes whole currency units (e.g. 800 MKD); the database stores hundredths.
  const priceCents =
    parsed.data.price == null ? null : Math.round(parsed.data.price * 100);
  const values = {
    name: parsed.data.name,
    durationMinutes: parsed.data.durationMinutes,
    priceCents,
    bufferMinutes: parsed.data.bufferMinutes ?? null,
  };
  const serviceId = formData.get("serviceId");

  if (typeof serviceId === "string" && serviceId) {
    await db
      .update(services)
      .set(values)
      .where(and(eq(services.id, serviceId), eq(services.shopId, shop.id)));
  } else {
    await db.insert(services).values({
      id: newId("svc"),
      shopId: shop.id,
      ...values,
      active: true,
      sortOrder: 99,
    });
  }

  refreshDashboard();
  return { success: serviceId ? "Service saved." : `Added ${values.name}.` };
}

export async function toggleServiceAction(serviceId: string, active: boolean) {
  const shop = await requireOwnerShop();

  await db
    .update(services)
    .set({ active })
    .where(and(eq(services.id, serviceId), eq(services.shopId, shop.id)));

  refreshDashboard();
}

export async function saveShopSettingsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const shop = await requireOwnerShop();

  const parsed = shopSettingsSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description"),
    phone: formData.get("phone"),
    address: formData.get("address"),
    primaryColor: formData.get("primaryColor"),
    reminderHoursBefore: formData.get("reminderHoursBefore"),
    timezone: formData.get("timezone"),
    currency: formData.get("currency"),
    language: formData.get("language"),
  });

  if (!parsed.success) {
    return { error: firstIssue(parsed.error, "Please check the highlighted details.") };
  }

  await db
    .update(shops)
    .set({
      name: parsed.data.name,
      description: parsed.data.description || null,
      phone: parsed.data.phone || null,
      address: parsed.data.address || null,
      primaryColor: parsed.data.primaryColor,
      reminderHoursBefore: parsed.data.reminderHoursBefore,
      timezone: parsed.data.timezone,
      currency: parsed.data.currency,
      language: parsed.data.language,
    })
    .where(eq(shops.id, shop.id));

  refreshDashboard();
  return { success: "Settings saved." };
}

export async function updateAppointmentStatusAction(
  appointmentId: string,
  status: "confirmed" | "cancelled" | "completed",
) {
  const shop = await requireOwnerShop();
  await setAppointmentStatus(shop, appointmentId, status);
  refreshDashboard();
}

export async function getDashboardContext() {
  const session = await getSession();
  if (!session) return null;
  const shop = await getUserShop(session.userId);
  return { session, shop };
}
