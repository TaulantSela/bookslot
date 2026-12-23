import { Card } from "@/components/ui";
import { fill, stringsFor, type Lang } from "@/lib/i18n";

export function CancelStatusCard({
  title,
  lang = "en",
  children,
}: {
  title: string;
  /** The language the client booked in. */
  lang?: Lang;
  children?: React.ReactNode;
}) {
  return (
    <main lang={lang} className="flex min-h-screen items-center justify-center bg-zinc-50 px-4">
      <Card className="max-w-md text-center">
        <h1 className="text-xl font-semibold text-zinc-900">{title}</h1>
        {children}
      </Card>
    </main>
  );
}

export function contactShopText(shopName: string, shopPhone: string | null, lang: Lang = "en") {
  const t = stringsFor(lang).cancel;
  return shopPhone
    ? fill(t.callShop, { shop: shopName, phone: shopPhone })
    : fill(t.contactShop, { shop: shopName });
}
