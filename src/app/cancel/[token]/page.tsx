import { redirect } from "next/navigation";
import { Button } from "@/components/ui";
import {
  canCustomerCancel,
  cancelAppointmentByToken,
  getAppointmentByCancelToken,
} from "@/lib/booking";
import { emitCustomerCancellation } from "@/lib/appointment-status";
import { fill, stringsFor, toLang } from "@/lib/i18n";
import { formatWhen } from "@/lib/i18n/format";
import { CancelStatusCard, contactShopText } from "./status-card";

export default async function CancelPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const row = await getAppointmentByCancelToken(token);

  async function confirm() {
    "use server";
    // Looked up again rather than closing over `row`, which Next would
    // serialize into the page for the action.
    const current = await getAppointmentByCancelToken(token);
    if (current && (await cancelAppointmentByToken(token))) {
      await emitCustomerCancellation(current.appointment);
    }
    redirect(`/cancel/${encodeURIComponent(token)}/done`);
  }

  if (!row) {
    const t = stringsFor("en").cancel;
    return (
      <CancelStatusCard title={t.notFound}>
        <p className="mt-2 text-sm text-zinc-600">{t.invalidLink}</p>
      </CancelStatusCard>
    );
  }

  const { appointment, shopName, shopPhone, serviceName, timezone } = row;
  const lang = toLang(appointment.language, toLang(row.shopLanguage, "en"));
  const t = stringsFor(lang).cancel;

  if (appointment.status === "cancelled") {
    return (
      <CancelStatusCard title={t.alreadyCancelled} lang={lang}>
        <p className="mt-2 text-sm text-zinc-600">{t.alreadyCancelledText}</p>
      </CancelStatusCard>
    );
  }

  if (!canCustomerCancel(appointment)) {
    return (
      <CancelStatusCard title={t.cantCancel} lang={lang}>
        <p className="mt-2 text-sm text-zinc-600">
          {t.cantCancelText} {contactShopText(shopName, shopPhone, lang)}
        </p>
      </CancelStatusCard>
    );
  }

  const [servicePart, ...rest] = fill(t.serviceAtShop, { shop: shopName }).split("{service}");
  return (
    <CancelStatusCard title={t.confirmTitle} lang={lang}>
      <p className="mt-3 rounded-lg bg-zinc-100 px-4 py-3 text-sm text-zinc-700">
        {servicePart}
        <span className="font-medium text-zinc-900">{serviceName}</span>
        {rest.join("{service}")}
        <br />
        {formatWhen(appointment.startsAt, appointment.endsAt, timezone, lang)}
      </p>
      <p className="mt-3 text-sm text-zinc-600">{t.freesSlot}</p>
      <form action={confirm} className="mt-6">
        <Button type="submit" variant="danger">
          {t.confirm}
        </Button>
      </form>
    </CancelStatusCard>
  );
}
