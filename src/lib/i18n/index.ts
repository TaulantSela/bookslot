import { en } from "./en";
import { mk } from "./mk";
import { sq } from "./sq";

// Languages for everything a shop's clients see: booking page, widget,
// cancel page and emails. The dashboard stays in English.
//
// Which language: an explicit choice (?lang= on the booking page, data-lang /
// `lang` on the embed), else the shop's own setting. Never the browser's:
// a shop set to Macedonian should look Macedonian on an English phone too.

export const LANGUAGES = ["en", "mk", "sq"] as const;
export type Lang = (typeof LANGUAGES)[number];

type English = typeof en;
export type Strings = { [Section in keyof English]: Record<keyof English[Section], string> };
export type WidgetStrings = Strings["widget"];

export const STRINGS: Record<Lang, Strings> = { en, mk, sq };

/** Each language in itself, for pickers and switchers. */
export const LANGUAGE_NAMES: Record<Lang, string> = {
  en: "English",
  mk: "Македонски",
  sq: "Shqip",
};

export function isLang(value: unknown): value is Lang {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value);
}

/** A valid language, else `fallback`. */
export function toLang(value: unknown, fallback: Lang): Lang {
  return isLang(value) ? value : isLang(fallback) ? fallback : "en";
}

export function stringsFor(lang: Lang): Strings {
  return STRINGS[lang] ?? STRINGS.en;
}

// A first guess for new shops, changed in Settings. Only where the timezone
// says which language; Kosovo shares Europe/Belgrade, so it isn't guessed.
const LANGUAGE_BY_TIMEZONE: Record<string, Lang> = {
  "Europe/Skopje": "mk",
  "Europe/Tirane": "sq",
};

export function guessLanguage(timezone: string): Lang {
  return LANGUAGE_BY_TIMEZONE[timezone] ?? "en";
}

/** "Hi {name}" + { name: "Ana" } → "Hi Ana". Unknown placeholders are left as they are. */
export function fill(template: string, values: Record<string, string | number> = {}) {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match,
  );
}

/** The staff label shops start with (src/db/schema.ts); shown translated until they change it. */
export const DEFAULT_STAFF_LABEL = "Staff member";

export function staffLabelFor(label: string, lang: Lang) {
  return label === DEFAULT_STAFF_LABEL ? stringsFor(lang).widget.staff : label;
}
