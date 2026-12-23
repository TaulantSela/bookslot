import { describe, expect, it } from "vitest";
import { appointmentEvent, buildIcs, googleCalendarUrl } from "./calendar";
import { internationalNumber, reminderDueAt, reminderText, smsLink, whatsappLink } from "./reminders";

const HOUR = 3_600_000;
const start = new Date("2030-01-10T09:00:00Z");

describe("reminderDueAt", () => {
  it("is the shop's hours before the start for bookings made well ahead", () => {
    const createdAt = new Date(start.getTime() - 7 * 24 * HOUR);
    expect(reminderDueAt({ startsAt: start, createdAt }, 24)).toEqual(new Date(start.getTime() - 24 * HOUR));
  });

  it("is halfway to the start for bookings made inside the reminder window", () => {
    const createdAt = new Date(start.getTime() - 10 * HOUR);
    expect(reminderDueAt({ startsAt: start, createdAt }, 24)).toEqual(new Date(start.getTime() - 5 * HOUR));
  });

  it("is none for bookings made less than two hours ahead", () => {
    const createdAt = new Date(start.getTime() - 90 * 60_000);
    expect(reminderDueAt({ startsAt: start, createdAt }, 24)).toBeNull();
  });
});

describe("phone reminders", () => {
  it("turns local numbers into international ones where the country is clear", () => {
    expect(internationalNumber("070 123 456", "Europe/Skopje")).toBe("38970123456");
    expect(internationalNumber("+389 70 123 456", "Europe/Berlin")).toBe("38970123456");
    expect(internationalNumber("00355 69 123 4567", "Europe/Skopje")).toBe("355691234567");
    expect(internationalNumber("068 123 4567", "Europe/Tirane")).toBe("355681234567");
    expect(internationalNumber("044 123 456", "Europe/Belgrade")).toBeNull();
    expect(internationalNumber("12", "Europe/Skopje")).toBeNull();
  });

  it("writes the text in the client's language", () => {
    const text = reminderText({
      customerName: "Arta",
      shopName: "Lakeside Barbers",
      serviceName: "Prerje",
      staffName: "Sam",
      startsAt: start,
      endsAt: new Date(start.getTime() + HOUR / 2),
      timezone: "Europe/Skopje",
      cancelUrl: "https://bookslot.example/cancel/abc",
      lang: "sq",
    });
    expect(text).toBe(
      "Përshëndetje Arta, kujtesë për terminin tuaj te Lakeside Barbers: Prerje me Sam, enj, 10 jan 2030 · 10:00–10:30. Për ta anuluar: https://bookslot.example/cancel/abc",
    );
  });

  it("builds SMS and WhatsApp links with the text filled in", () => {
    expect(smsLink("070 123 456", "Hi & bye")).toBe("sms:070123456?&body=Hi%20%26%20bye");
    expect(whatsappLink("070 123 456", "Europe/Skopje", "Hi")).toBe("https://wa.me/38970123456?text=Hi");
    expect(whatsappLink("044 123 456", "Europe/Belgrade", "Hi")).toBeNull();
  });
});

describe("calendar", () => {
  const event = appointmentEvent({
    appointmentId: "appt_1",
    startsAt: start,
    endsAt: new Date(start.getTime() + HOUR / 2),
    shopName: "Salloni, Ana; Struga",
    shopAddress: "Rruga 1, Struga",
    serviceName: "Prerje",
    staffName: "Besa",
    cancelUrl: "https://bookslot.example/cancel/abc",
    lang: "sq",
  });

  it("writes a valid .ics with an alarm an hour before", () => {
    const ics = buildIcs(event, new Date("2030-01-01T00:00:00Z"));
    expect(ics.split("\r\n")).toEqual(
      expect.arrayContaining([
        "UID:appt_1@bookslot",
        "DTSTAMP:20300101T000000Z",
        "DTSTART:20300110T090000Z",
        "DTEND:20300110T093000Z",
        "SUMMARY:Prerje · Salloni\\, Ana\\; Struga",
        "LOCATION:Rruga 1\\, Struga",
        "STATUS:CONFIRMED",
        "TRIGGER:-PT60M",
      ]),
    );
    expect(ics.replace(/\r\n /g, "")).toContain(
      "DESCRIPTION:Prerje me Besa\\nAnulo terminin: https://bookslot.example/cancel/abc",
    );
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("folds long lines without splitting characters", () => {
    const long = buildIcs({ ...event, description: "ш".repeat(100) });
    for (const line of long.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    const unfolded = long.replace(/\r\n /g, "");
    expect(unfolded).toContain(`DESCRIPTION:${"ш".repeat(100)}`);
  });

  it("marks cancelled appointments and drops the alarm", () => {
    const ics = buildIcs({ ...event, cancelled: true });
    expect(ics).toContain("STATUS:CANCELLED");
    expect(ics).not.toContain("VALARM");
  });

  it("links to Google Calendar with the same event", () => {
    const url = new URL(googleCalendarUrl(event));
    expect(url.searchParams.get("action")).toBe("TEMPLATE");
    expect(url.searchParams.get("dates")).toBe("20300110T090000Z/20300110T093000Z");
    expect(url.searchParams.get("location")).toBe("Rruga 1, Struga");
  });
});
