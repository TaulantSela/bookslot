import Link from "next/link";
import { canCustomerCancel, getAppointmentByCancelToken } from "@/lib/booking";
import { fill, stringsFor, toLang } from "@/lib/i18n";
import { CancelStatusCard, contactShopText } from "../status-card";

// Read-only on purpose: a GET (link previews, email scanners, refreshes)
// must never cancel anything. The cancellation happens in the form action.
export default async function CancelDonePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const row = await getAppointmentByCancelToken(token);

  if (!row) {
    const t = stringsFor("en").cancel;
    return (
      <CancelStatusCard title={t.notFound}>
        <p className="mt-2 text-sm text-zinc-600">{t.invalidLink}</p>
      </CancelStatusCard>
    );
  }

  const lang = toLang(row.appointment.language, toLang(row.shopLanguage, "en"));
  const t = stringsFor(lang).cancel;

  if (row.appointment.status === "cancelled") {
    return (
      <CancelStatusCard title={t.cancelled} lang={lang}>
        <p className="mt-2 text-sm text-zinc-600">{fill(t.cancelledText, { shop: row.shopName })}</p>
      </CancelStatusCard>
    );
  }

  if (canCustomerCancel(row.appointment)) {
    return (
      <CancelStatusCard title={t.notYet} lang={lang}>
        <p className="mt-2 text-sm text-zinc-600">
          {t.stillBooked}{" "}
          <Link
            href={`/cancel/${encodeURIComponent(token)}`}
            className="text-brand-600 hover:underline"
          >
            {t.cancelHere}
          </Link>
          .
        </p>
      </CancelStatusCard>
    );
  }

  return (
    <CancelStatusCard title={t.notCancelled} lang={lang}>
      <p className="mt-2 text-sm text-zinc-600">
        {t.couldNotCancel} {contactShopText(row.shopName, row.shopPhone, lang)}
      </p>
    </CancelStatusCard>
  );
}
