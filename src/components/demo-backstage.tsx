"use client";

import { useEffect, useState } from "react";

// Below the demo clinic's site on /demo/dental: after a test booking, the
// signed webhook BookSlot sent to the clinic's server and the API call that
// server makes with its key (src/app/api/demo/activity). Listens for the
// widget's bubbling "bookslot:booked" DOM event, so the example site itself
// stays exactly as in examples/nextjs-pro.

type Activity = {
  setUp: boolean;
  webhook: {
    url: string;
    event: string;
    status: "pending" | "succeeded" | "failed";
    attempts: number;
    statusCode: number | null;
    error: string | null;
    payload: unknown;
  } | null;
  api: { path: string; status: number; body: unknown } | null;
};

const POLL_MS = 1500;
const MAX_POLLS = 15;

function Json({ value }: { value: unknown }) {
  return (
    <pre className="mt-3 max-h-80 overflow-auto rounded-lg bg-zinc-950 p-4 text-xs leading-relaxed text-zinc-100">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function Badge({ tone, children }: { tone: "ok" | "wait" | "bad"; children: React.ReactNode }) {
  const tones = {
    ok: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
    wait: "bg-zinc-100 text-zinc-600 ring-zinc-500/20",
    bad: "bg-red-50 text-red-700 ring-red-600/20",
  };
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${tones[tone]}`}>{children}</span>;
}

export function DemoBackstage() {
  const [appointmentId, setAppointmentId] = useState<string | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    function onBooked(event: Event) {
      const id = (event as CustomEvent<{ appointmentId?: unknown }>).detail?.appointmentId;
      if (typeof id !== "string") return;
      setActivity(null);
      setFailed(false);
      setAppointmentId(id);
    }
    document.addEventListener("bookslot:booked", onBooked);
    return () => document.removeEventListener("bookslot:booked", onBooked);
  }, []);

  useEffect(() => {
    if (!appointmentId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let polls = 0;

    async function poll() {
      polls++;
      try {
        const response = await fetch(`/api/demo/activity?appointment=${encodeURIComponent(appointmentId!)}`, {
          cache: "no-store",
        });
        const data: Activity = await response.json();
        if (stopped) return;
        setActivity(data);
        const done = !data.setUp || data.api !== null || (data.webhook?.attempts ?? 0) > 0;
        if (!done && polls < MAX_POLLS) timer = setTimeout(poll, POLL_MS);
      } catch {
        if (!stopped) setFailed(true);
      }
    }

    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [appointmentId]);

  const webhook = activity?.webhook;

  return (
    <section className="border-t border-zinc-200 bg-zinc-50 px-4 py-16 sm:px-6">
      <div className="mx-auto max-w-4xl">
        <p className="text-sm font-medium text-brand-600">BookSlot demo · Pro API and webhooks</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-900">Behind the scenes</h2>
        <p className="mt-2 max-w-2xl text-zinc-600">
          What the clinic&apos;s own server sees. For every booking BookSlot sends a signed webhook; the server checks
          the signature, then reads the appointment from the REST API with its key. Here a small receiver inside
          BookSlot plays the clinic&apos;s server.
        </p>

        {!appointmentId ? (
          <p className="mt-8 rounded-2xl border border-dashed border-zinc-300 bg-white px-6 py-8 text-center text-sm text-zinc-500">
            Book a test appointment above. The webhook and the API call show up here.
          </p>
        ) : failed || activity?.setUp === false ? (
          <p className="mt-8 rounded-2xl border border-zinc-200 bg-white px-6 py-8 text-center text-sm text-zinc-500">
            The live API demo isn&apos;t set up on this server.
          </p>
        ) : (
          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-zinc-200 bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium text-zinc-900">1 · Webhook to the clinic&apos;s server</h3>
                {!webhook || (webhook.status === "pending" && webhook.attempts === 0) ? (
                  <Badge tone="wait">Sending…</Badge>
                ) : webhook.status === "succeeded" ? (
                  <Badge tone="ok">{webhook.statusCode} · signature verified</Badge>
                ) : (
                  <Badge tone="bad">{webhook.error ?? "Failed"}</Badge>
                )}
              </div>
              <p className="mt-1 font-mono text-xs text-zinc-500">
                POST {webhook?.url ?? "/api/demo/webhook"} · BookSlot-Signature: t=…,v1=…
              </p>
              {webhook && <Json value={webhook.payload} />}
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium text-zinc-900">2 · The server asks the API</h3>
                {activity?.api ? (
                  <Badge tone={activity.api.status === 200 ? "ok" : "bad"}>{activity.api.status}</Badge>
                ) : (
                  <Badge tone="wait">Waiting for the webhook…</Badge>
                )}
              </div>
              <p className="mt-1 font-mono text-xs text-zinc-500">
                GET {activity?.api?.path ?? `/api/v1/appointments/${appointmentId}`} · Authorization: Bearer bsk_…
              </p>
              {activity?.api && <Json value={activity.api.body} />}
            </div>
          </div>
        )}

        <p className="mt-6 text-sm text-zinc-500">
          Reference: <a href="/docs/api" className="text-brand-600 hover:underline">API and webhooks docs</a>.
        </p>
      </div>
    </section>
  );
}
