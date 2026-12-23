import { describe, expect, it } from "vitest";
import { validateCustomer } from "@/lib/booking-form";
import { formatMinutes } from "@/lib/duration";
import { renderAppointmentEmail } from "@/lib/email";
import { formatPrice } from "@/lib/regional";
import { formatDuration, formatWait, formatWhen } from "./format";
import { LANGUAGES, STRINGS, fill, guessLanguage, staffLabelFor, toLang } from "./index";

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

// Translations that say it differently on purpose and leave a placeholder out.
const DROPPED: Record<string, string[]> = {
  // "That barber isn't available…" doesn't decline well, so mk/sq say "the person you picked".
  "errors.staffUnavailable": ["staff"],
};

describe("translations", () => {
  const english = STRINGS.en;

  for (const lang of LANGUAGES) {
    it(`${lang} has every text, with the same placeholders as English`, () => {
      for (const [section, texts] of Object.entries(english)) {
        for (const [key, text] of Object.entries(texts)) {
          const translated = (STRINGS[lang] as Record<string, Record<string, string>>)[section][key];
          expect(translated, `${lang}.${section}.${key}`).toBeTruthy();
          const dropped = DROPPED[`${section}.${key}`] ?? [];
          const expected = placeholders(text).filter((p) => lang === "en" || !dropped.includes(p));
          expect(placeholders(translated), `${lang}.${section}.${key}`).toEqual(expected);
        }
      }
    });
  }
});

describe("helpers", () => {
  it("fills placeholders once, leaving unknown ones", () => {
    expect(fill("Hi {name}, {name}!", { name: "Ana" })).toBe("Hi Ana, Ana!");
    expect(fill("{shop} at {time}", { shop: "{time}" })).toBe("{time} at {time}");
  });

  it("picks a valid language or the fallback", () => {
    expect(toLang("sq", "en")).toBe("sq");
    expect(toLang("de", "mk")).toBe("mk");
    expect(toLang(undefined, "en")).toBe("en");
  });

  it("guesses a new shop's language only where the timezone tells", () => {
    expect(guessLanguage("Europe/Skopje")).toBe("mk");
    expect(guessLanguage("Europe/Tirane")).toBe("sq");
    expect(guessLanguage("Europe/Belgrade")).toBe("en");
  });

  it("translates the default staff label but not the shop's own", () => {
    expect(staffLabelFor("Staff member", "sq")).toBe("Punonjësi");
    expect(staffLabelFor("Berber", "sq")).toBe("Berber");
  });
});

const start = new Date("2026-12-28T09:30:00Z");
const end = new Date("2026-12-28T10:00:00Z");

describe("formatting", () => {
  it("writes dates in each language", () => {
    expect(formatWhen(start, end, "Europe/Skopje", "en")).toBe("Mon, 28 Dec 2026 · 10:30–11:00");
    expect(formatWhen(start, end, "Europe/Skopje", "mk")).toBe("пон, 28 дек 2026 · 10:30–11:00");
    expect(formatWhen(start, end, "Europe/Skopje", "sq")).toBe("hën, 28 dhj 2026 · 10:30–11:00");
  });

  it("writes durations, the same as before in English", () => {
    for (const minutes of [0, 15, 45, 60, 90, 1440, 2880, 10080, 20160]) {
      expect(formatDuration(minutes, "en")).toBe(formatMinutes(minutes));
    }
    expect(formatDuration(90, "mk")).toBe("1 ч 30 мин");
    expect(formatDuration(60, "sq")).toBe("1 orë");
    expect(formatDuration(2880, "mk")).toBe("2 дена");
  });

  it("writes waits", () => {
    expect(formatWait(1, "mk")).toBe("1 секунда");
    expect(formatWait(30, "sq")).toBe("30 sekonda");
    expect(formatWait(61, "mk")).toBe("2 минути");
    expect(formatWait(60, "sq")).toBe("1 minutë");
  });

  it("writes prices the local way", () => {
    expect(formatPrice(80_000, "MKD", "mk")).toBe("800\u00a0ден.");
    expect(formatPrice(80_000, "MKD")).toBe("MKD\u00a0800");
  });
});

describe("client messages", () => {
  it("validates the booking form in the client's language", () => {
    const fields = { phone: "required", email: "optional", notes: "optional" } as const;
    expect(validateCustomer(fields, { name: "Ana" }, "mk")).toEqual({
      error: "Внесете го вашиот телефонски број.",
    });
    expect(validateCustomer(fields, { name: "Ana" })).toEqual({ error: "Please enter your phone number." });
  });

  it("writes emails in the booking's language and escapes what clients typed", () => {
    const email = {
      to: "arta@example.com",
      customerName: "Arta <b>",
      shopName: "Salloni & Co",
      serviceName: "Prerje",
      staffName: "Besa",
      startsAt: start,
      endsAt: end,
      timezone: "Europe/Skopje",
      cancelUrl: "https://bookslot.example/cancel/x",
      language: "sq",
    };
    const confirmed = renderAppointmentEmail("confirmed", email);
    expect(confirmed.subject).toBe("Konfirmuar: Prerje te Salloni & Co");
    expect(confirmed.html).toContain("Përshëndetje Arta &lt;b&gt;, termini juaj te <strong>Salloni &amp; Co</strong> u rezervua.");
    expect(confirmed.html).toContain("me Besa");
    expect(confirmed.html).toContain("hën, 28 dhj 2026 · 10:30–11:00");
    expect(confirmed.html).toContain('lang="sq"');

    const reminder = renderAppointmentEmail("reminder", { ...email, language: "xx" });
    expect(reminder.subject).toBe("Reminder: Prerje at Salloni & Co");
  });
});
