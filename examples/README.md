# Example host sites

Two small websites that embed BookSlot, one per plan. BookSlot also serves both at `/demo`, linked from the landing page's **See demo** button.

| | Site | Plan | Integration | Live in the demo |
|---|---|---|---|---|
| [`html-free/`](html-free/index.html) | Lakeside Barbers | Free | One `<script>` tag | `/demo/barbershop` |
| [`nextjs-pro/`](nextjs-pro/app/booking-section.tsx) | Bright Smile Dental | Pro | [`@bookslot/react`](../packages/react) | `/demo/dental` |

The Free site gets the widget in the shop's dashboard colour, with the "Powered by BookSlot" badge, resizing to fit.

The Pro site goes further:
- **Theme:** the widget matches the clinic's dark theme.
- **Prefill:** the signed-in patient's details are filled in by `postMessage`, never in the URL.
- **Service switching:** the clinic's own treatment list switches the widget's service.
- **Booking events:** a booking shows up in the clinic's page through the `booked` event.
- **Allowed websites:** only `localhost:3001` (and BookSlot itself) may embed the clinic's widget.
- **API and webhooks:** on `/demo/dental`, a booking shows the signed `appointment.created` webhook and the `GET /api/v1/appointments/:id` call the clinic's server makes (see [Live API demo](#live-api-demo)).

The Next.js site uses the [`@bookslot/react`](../packages/react) package (`npm install @bookslot/react`). Inside this repo the import resolves to the package source, so the example always runs the current code.

The demo pages render these exact files:
- `/demo/barbershop` serves `html-free/index.html` with the widget address swapped.
- `/demo/dental` renders `nextjs-pro/app/clinic-site.tsx`.

So changing an example changes the demo too.

## Run them

From the repo root:

1. Add the two example businesses (check which database `.env.local` points at first), then start BookSlot:

   ```bash
   npx tsx --env-file=.env.local scripts/seed-examples.ts
   npm run dev                      # BookSlot on http://localhost:3000
   ```

2. Serve the HTML site from any other origin:

   ```bash
   python3 -m http.server 5500 --directory examples/html-free
   ```

   Open http://localhost:5500.

3. Run the Next.js site. It uses the repo's own dependencies, so there is nothing to install:

   ```bash
   npm run example:pro              # http://localhost:3001
   ```

If BookSlot runs somewhere other than `http://localhost:3000`, change the `<script src>` in `html-free/index.html` and set `NEXT_PUBLIC_BOOKSLOT_URL` for the Next.js site:

```bash
NEXT_PUBLIC_BOOKSLOT_URL=http://localhost:3100 npm run example:pro
```

Owner logins for both businesses use the password `demo12345`: `barber@example.com` and `dental@example.com`.

## Live API demo

`seed-examples.ts` also gives Bright Smile Dental what the **Behind the scenes** panel on `/demo/dental` needs:
- **An API key:** derived from `AUTH_SECRET` (`src/lib/demo.ts`), so the server can use it without storing it. Only its hash is in the database, like any key.
- **A webhook:** to `NEXT_PUBLIC_APP_URL` + `/api/demo/webhook`. That receiver checks the signature, as a real clinic's server would.

After a booking, the page polls `/api/demo/activity`. It answers only for the demo clinic, and only for bookings from the last hour.

The seed has to run with the env of the deployment that serves the demo, so the key and the webhook address match it. For production, from the repo root:

```bash
cd ~/Personal/Projects/bookslot
vercel env pull .env.production.local --environment=production
npx tsx --env-file=.env.production.local scripts/seed-examples.ts
rm .env.production.local
```

Running it again changes nothing. It skips the API demo, saying so, if `AUTH_SECRET` is missing. Locally (`npm run dev`) the webhook goes to `http://localhost:3000`. Production refuses that address, so the panel needs a public URL there.
