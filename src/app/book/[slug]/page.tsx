import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { BookingWidget } from "@/components/booking-widget";
import { getPublicBookingContext } from "@/lib/booking";
import { buildBadgeUrl } from "@/lib/email";
import { LANGUAGES, LANGUAGE_NAMES, fill, stringsFor } from "@/lib/i18n";
import { buildThemeCss } from "@/lib/theme";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// Shared by generateMetadata and the page, so the shop is loaded once per request.
const getContext = cache(getPublicBookingContext);

/** ?lang=sq, if given: the switcher below the widget links to the other languages. */
async function requestedLang(searchParams: Props["searchParams"]) {
  const { lang } = await searchParams;
  return Array.isArray(lang) ? lang[0] : lang;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ slug }, lang] = await Promise.all([params, requestedLang(searchParams)]);
  const context = await getContext(slug, lang);
  if (!context) return { title: "Booking page not found" };
  const { shop } = context;
  const t = stringsFor(context.lang).page;
  return {
    // The shop's page, so its name leads and no "· BookSlot" suffix is added.
    title: { absolute: fill(t.title, { shop: shop.name }) },
    description: shop.description ?? fill(t.description, { shop: shop.name }),
  };
}

export default async function BookPage({ params, searchParams }: Props) {
  const [{ slug }, requested] = await Promise.all([params, requestedLang(searchParams)]);
  const context = await getContext(slug, requested);
  if (!context) notFound();

  const { shop, lang, strings, staffLabel, services, staff, fields, entitlements, bookingOpen, closedMessage, lastBookableDate } =
    context;
  const css = buildThemeCss({ shopPrimary: shop.primaryColor, selector: ".bookslot" });
  const phoneHref = shop.phone ? `tel:${shop.phone.replace(/[^\d+]/g, "")}` : null;

  return (
    <main className="min-h-screen bg-zinc-50 px-4 py-8 sm:py-12">
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <BookingWidget
        lang={lang}
        t={strings}
        shopSlug={shop.slug}
        shopName={shop.name}
        timezone={shop.timezone}
        services={services}
        lastBookableDate={lastBookableDate}
        fields={fields}
        staff={staff}
        staffLabel={staffLabel}
        staffChoice={shop.staffChoice === "auto" ? "auto" : "choose"}
        bookingOpen={bookingOpen}
        closedMessage={closedMessage}
        badgeHref={entitlements.showBadge ? buildBadgeUrl(shop.slug) : undefined}
      />
      {(shop.address || shop.phone) && (
        <p className="mx-auto mt-5 flex max-w-lg flex-wrap justify-center gap-x-4 gap-y-1 text-center text-sm text-zinc-500">
          {shop.address && <span>{shop.address}</span>}
          {shop.phone && phoneHref && (
            <a href={phoneHref} className="hover:text-zinc-900">
              {shop.phone}
            </a>
          )}
        </p>
      )}
      <nav
        aria-label={stringsFor(lang).page.language}
        className="mx-auto mt-4 flex max-w-lg justify-center gap-4 text-sm"
      >
        {LANGUAGES.map((code) => (
          <a
            key={code}
            href={`?lang=${code}`}
            hrefLang={code}
            lang={code}
            aria-current={code === lang ? "true" : undefined}
            className={code === lang ? "font-medium text-zinc-900" : "text-zinc-500 hover:text-zinc-900"}
          >
            {LANGUAGE_NAMES[code]}
          </a>
        ))}
      </nav>
    </main>
  );
}
