# Lumai Ghar — full booking demo

A responsive private-stay booking website with live availability, add-ons, a
Razorpay checkout in demo mode, WhatsApp confirmation previews, and a backend
that stores every booking and inquiry for the future admin panel.

## Run it

```bash
cd nivara-stays
npm install
npm start
```

Open **http://localhost:3000**

The server runs on port `3000` by default. This demo needs no Razorpay account,
no WhatsApp account, and no database.

## What the client can test

1. Search by destination, check-in / check-out, guests and home type.
2. Filter 2 BHK, 3 BHK, and villas / 4 BHK homes.
3. Open a home and see live availability, nightly pricing, cleaning fee, service
   fee and taxes.
4. Add airport pickup, daily breakfast or early check-in.
5. Add guest details and continue to the payment step.
6. Click **Pay securely** → the demo Razorpay checkout opens.
7. Click **Pay** to create a confirmed booking. Use **Simulate a failed payment**
   to show the failure path.
8. The confirmation view shows the booking reference, stay summary, amount paid,
   and WhatsApp-ready confirmation previews for both the guest and host.
9. Submit the concierge form to create an inquiry. The host gets a WhatsApp
   preview link and the inquiry is stored for the admin panel.

The demo payment sheet clearly says **TEST MODE**. No money is charged.

## Try an unavailable date

One property has a host blackout and every confirmed booking blocks its dates.
The blocks are calculated relative to today, so the demo always has a working
example:

- **The Mango House**: blocked from today +14 to today +17.
- **The Coffee Estate**: blocked from today +21 to today +23.

A booking created during the demo also immediately becomes unavailable for the
same dates.

## Payments — demo vs real Razorpay

By default the app is in **demo payment mode**. This is intentional: it works
without connecting any Razorpay account.

To use real Razorpay **test** checkout:

1. Create `.env` from `.env.example`.
2. Add `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` (test keys).
3. Restart the server.

The app will automatically load the real Razorpay Checkout and verify the
payment signature on the backend. Demo simulation is disabled as soon as both
keys are present. Use Razorpay test cards / test UPI only. No code changes are
needed.

## WhatsApp setup

### Demo mode (default)

Without WhatsApp credentials the messages are simulated and saved with the
booking. The confirmation screen provides real `wa.me` links so the guest or
host can open the prefilled confirmation in WhatsApp. The admin preview uses
`HOST_WHATSAPP`.

Set the host number in `.env`:

```env
HOST_WHATSAPP=919876543210
```

Use country code, digits only. Without a real number the default is a
placeholder and the link will not reach anyone.

### Automatic WhatsApp Cloud API

Add these to `.env`:

```env
WHATSAPP_TOKEN=...
WHATSAPP_PHONE_NUMBER_ID=...
WHATSAPP_VERIFY_TOKEN=lumai-demo-verify
HOST_WHATSAPP=919876543210
```

On payment success the server sends a WhatsApp text message to the guest and the
host, and returns the real send status on the confirmation screen.

Configure the Meta webhook:

- Callback URL: `https://your-domain.com/api/whatsapp/webhook`
- Verify token: value of `WHATSAPP_VERIFY_TOKEN`
- Subscribe to the `messages` field.

Incoming WhatsApp messages are stored in `data/whatsapp-inbox.json` and available
through the admin API, so inquiries can be handled from the future admin panel.

**Production note:** WhatsApp Cloud API requires an approved message template for
business-initiated messages outside the 24-hour customer service window. The demo
sends a plain text message; before going live, create a confirmation template and
switch the send function to a template payload. The integration point is
`sendWhatsApp()` in `server.js`.

## Admin data and APIs

No admin panel UI is built — as requested. The backend is already collecting the
data the panel will need.

- Bookings: `data/bookings.json`
- Inquiries: `data/inquiries.json`
- Incoming WhatsApp messages: `data/whatsapp-inbox.json`

Protected read APIs (use header `x-admin-key` or query `?key=`):

```text
GET /api/admin/bookings
GET /api/admin/inquiries
GET /api/admin/inbox
```

Default key: `lumai-admin-demo` — change `ADMIN_KEY` in `.env` before deploying.

## Project structure

```text
nivara-stays/
  server.js          Express API, availability, pricing, Razorpay, WhatsApp
  docs/              Static site — served locally by Express and published via GitHub Pages
    index.html       Landing page + booking + payment + confirmation UI
    styles.css       Responsive design system
    app.js           Search, availability, booking and payment flow
  data/              JSON storage for demo bookings / inquiries / inbox
  .env.example
```

## GitHub Pages

The front-end in `docs/` is published with GitHub Pages (branch `main`, folder `/docs`).
The live demo shows the full UI; booking/payment/WhatsApp calls need the Node server, so
those buttons work when the site runs locally (or on any Node host).

## Demo limitations (by design)

- Data is stored in JSON files, not a production database.
- Pending payment orders are held in memory for 30 minutes.
- Email confirmations are not sent; the confirmation is on-screen, downloadable,
  and WhatsApp-ready.
- Admin panel is not built yet.
- Before production: move data to a database, add auth/rate limiting, persist
  Razorpay orders/webhooks, use approved WhatsApp templates, and configure a real
  host number.
