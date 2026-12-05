# RestaurantFlow (version 0.3)

Table ordering for busy, casual restaurants such as noodle bars. Guests order from their phone with the table QR
code, servers take orders at the table, the kitchen works by station, and each dish goes out as soon as it's ready.
Everything for a table goes on one bill. Guests can pay from their phone (demo mode for now) or pay their server.

> **Status: demo / small pilot only. Not production-ready.**
> Data is stored in one JSON file on the computer running the server. There are no backups and no HTTPS.
> Allergen and calorie figures in the demo menu are **made up**. Read [Known limitations](#known-limitations).

## Requirements

- Node.js 22 or newer (tested on Node 24). No `npm install`: the app uses Node's built-in modules only.
- Internet is needed only for web fonts and for drawing QR codes on the Admin page. Ordering works without it.

## Run it

```bash
cd restaurantflow
cp .env.example .env     # optional, see Settings
npm start                # noodle-bar menu, teal look, on http://localhost:3000
```

| Screen | URL | Device | What it's for |
|---|---|---|---|
| Start page | http://localhost:3000/ | any | Links to every screen |
| Guest menu | http://localhost:3000/menu?table=T01 | phone | What a guest sees after scanning the QR code |
| Table bill | `/order?id=…` (opens after ordering) | phone | Rounds, dish status, Pay now, call a server, ask for the bill |
| Floor | http://localhost:3000/staff | handheld / iPad | Tables, guest orders to check, order pad, pass, payments |
| Kitchen | http://localhost:3000/kitchen | tablet per section | All sections, or one section with `/kitchen?station=wok` |
| Admin | http://localhost:3000/admin | desktop | Dishes, allergens, calories, options, tables, QR codes |

The terminal also prints the **Wi-Fi address** (e.g. `http://192.168.1.20:3000`). Phones and tablets on the same
Wi-Fi must use that address; `localhost` only works on the computer running the server.

Other commands:

| Command | What it does |
|---|---|
| `npm run reset-data` | Server stopped: delete the noodle demo data so the next start is fresh |
| `npm run start:classic` | The older "Corner Kitchen" café demo on http://localhost:3001 (data in `data/`) |
| `npm run reset-classic` | Delete the café demo data |
| `npm test` | Starts a test server on port 3199 and runs 62 API checks (uses `.test-data/`, never your data) |
| `npm run check` | Syntax check of the server files |

### Settings (`.env`)

| Variable | Meaning |
|---|---|
| `STAFF_PIN` | PIN for the floor, kitchen and admin screens. **If empty, the app runs in DEMO MODE** and those screens are open to anyone on the network (a black banner says so). |
| `PORT` | Port, default `3000`. |
| `PUBLIC_BASE_URL` | Address printed in the QR codes, e.g. `https://order.example.co.uk`. Optional. |
| `THEME` | `classic` (default, the teal look) or `noodle` (an alternative red noodle-bar style). |
| `SEED_FILE`, `DATA_DIR` | Demo menu to start from, and where `db.json` is kept. Defaults: `seed/noodle.json`, `data-noodle/`. |

`.env` and the data folders are in `.gitignore`. Never commit them.

## Demo walk-through (about 5 minutes)

Open the guest menu on a phone (or a narrow browser window) and the Floor and Kitchen screens on other devices.

1. **Guest orders.** On `/menu?table=T01` open **13 chilli beef ramen**, pick a spice level and an extra (price
   updates), add it. Use **Allergens & diet** to hide dishes with an allergen. Open the basket, **Review order**.
   The guest is asked about allergies first. Tick e.g. sesame: the confirm step warns that the ramen contains it.
   Send it. The bill page shows "Waiting for a server".
2. **Server checks it.** On `/staff` an alert says *Guest order to check · ALLERGY*. Open it: the allergy is at the
   top and the clashing dish is flagged. Talk to the table, then **Send to kitchen** (or remove a dish with a reason).
3. **Each kitchen section cooks its own dishes.** Open `/kitchen?station=wok`, `?station=grill`, `?station=cold` and
   `?station=bar` on separate tablets (links are in Admin → Kitchen sections). Each section sees only its dishes, plus
   what the other sections are doing for that table. Tap a dish when it's done, or **Send … dishes** for the whole
   ticket: they go to the pass straight away, without waiting for the other sections. Turn on **Sound** to hear new
   dishes arrive.
4. **Server runs it.** On `/staff` → **Ready to serve** (it beeps when sound is on), each dish shows which section sent
   it and how many are still cooking for the table. Take it out and tap **Served**.
5. **Server takes an order.** On a free table tap **Seat**, choose the number of people and answer the allergy
   question. The order pad opens: type a dish number such as `02` and press Enter, or tap dishes. **Send to kitchen.**
6. **Guest needs something.** On the guest bill page tap **Call a server** or **Ask for the bill**. It appears on the
   floor screen.
7. **Guest pays from their phone (demo).** On the guest bill page tap **Pay now**. Choose the whole bill, split
   equally or another amount, add a tip, **Continue**, then tap a demo payment button. Nothing is charged. The bill
   updates on the phone, and the floor screen shows a green *Paid online* alert and *Paid · ready to close* on the
   table. Staff can **Refund** an online payment (tap twice). Switch this off in Admin → Settings.
8. **Server takes payment.** Open the table, **Take payment**. Take the money on your own card machine or in cash, then record
   it here: amount, tip, card/cash, and split equally if needed. When nothing is left to pay, **Close table**.
   Closing an unpaid bill needs a reason. Closed bills are listed under **Closed bills**.

## What's in version 0.3

- **One bill per table** with several rounds of orders, from guests and servers.
- **Guest QR orders are checked by a server** before they go to the kitchen. Server orders go straight in.
- **Allergies:** each table is asked once (guest before the first order, server when seating). The 14 UK allergens
  are recorded per dish and per option (e.g. "add egg" adds egg). Clashes are flagged to the guest, the server and
  the kitchen. Dishes with allergens not entered count as a clash and tell guests to ask staff.
- **Calories** per dish and "Adults need around 2000 kcal a day", as required for large chains in England.
- **Dish options** (spice level, extras, leave out, sauces) with prices and allergens, set up in Admin.
- **Kitchen sections:** the restaurant names its own sections in Admin (e.g. wok, grill, cold, drinks) and picks a
  section for each dish. Each section has its own screen and sends its dishes to the pass as soon as they're done,
  so guests get food as it's ready instead of waiting for the slowest dish.
- **Dish-by-dish status:** to cook → ready (at the pass) → served, or removed with a reason.
- **Call a server** and **Ask for the bill** from the guest's phone.
- **Pay from your phone (demo):** guests pay all, an equal share or any amount, with an optional tip. A guest can't
  pay while a server still has to check their latest order. Each payment gets a reference, retries never pay twice,
  and staff see it straight away. **No real money moves and no card details are asked for.**
- **Staff-recorded payments:** card machine or cash, recorded in the app. The app never sees card details.
- **Sold out** dishes can be switched off from the floor screen.

## Real online payments (next step)

Demo mode shows the whole flow without a payment provider. To take real money:

1. The restaurant opens an account with a payment provider (e.g. Stripe, Square or Adyen) in its own name.
2. The site runs on a proper web address with HTTPS (needed for phone wallets and for phones off the Wi-Fi).
3. `guestPay` in `server.js` creates the payment with the provider and sends the guest to the provider's secure
   page. The payment is recorded only when the provider confirms it (webhook). Card details never reach this app.
4. Refunds go through the provider, and a daily report matches payments against the provider's payouts.

## Table QR codes

1. Open **Admin → Tables & QR codes**.
2. Check **Address phones will open** (pre-filled with this computer's Wi-Fi address, or `PUBLIC_BASE_URL`).
3. Tap **Print QR codes**. Print on card and laminate. Scan one to check it opens the right table.

If the computer's Wi-Fi address changes, the printed codes stop working. Give the computer a fixed IP in the
router, or use a proper domain (see FOLLOW-UP.md).

## Look and pictures

- The default look is the app's own teal design (`public/css/app.css`). The demo menu ("Noodle Bench (demo)") is
  `seed/noodle.json` with original drawings `public/img/dishes/item-nb-*.svg`.
- `THEME=noodle` switches to an alternative red noodle-bar style (`public/css/theme-noodle.css`). It is not used by
  default. **No real restaurant's name, logo, menu text or photos are used. Keep it that way.**
- The café demo uses stock photos from Unsplash, credited in `PHOTO-SOURCES.md` and at `/credits.html`.
- Replace the demo menu, allergens, calories and pictures with the restaurant's own before any real use, then empty
  the **Demo notice** in Admin → Settings.

## How it works

```
restaurantflow/
  server.js            HTTP server, routes, staff sign-in, static files
  server/store.js      JSON file storage (atomic write), change notifications, data upgrades
  server/orders.js     order and dish validation, rounds, dish status changes
  server/visits.js     table visits (one bill per table), allergies, totals, payments
  server/menu.js       menu, option group and table validation for Admin
  shared/              money, statuses and allergens: used by the server and the browser
  seed/noodle.json     noodle-bar demo data (default)
  seed/seed.json       café demo data
  public/              guest, floor, kitchen and admin pages (plain HTML/CSS/JS)
  tools/api-test.js    automated API checks (npm test)
```

- **Realtime:** long-polling (the server holds each request up to 25 s until something changes).
- **Money:** integer pence everywhere. Prices and option prices always come from the server.
- **Receipts stay accurate:** each dish on an order keeps its name, price, options, allergens and calories at the time
  it was ordered.
- **No duplicate orders:** each submission carries a `clientRequestId`; retries return the same order.
- **Old data is upgraded** automatically when the server starts (tested with the café demo data).

## Known limitations

- **Demo data:** allergens and calories in the demo menu are invented. A restaurant must enter its own from
  recipe and supplier sheets. This app supports an allergy process; it does not replace it.
- **Storage is demo-grade:** one JSON file, one server process, no backups. A real pilot needs a database.
- **No HTTPS** and **one shared staff PIN**; staff sign in again after a restart. Demo mode has no protection.
- **Anyone with a table's QR link can order for that table**, which is why guest orders are checked by a server.
- **Online payment is a demo:** no money moves. If a dish is removed after a guest has paid, the bill shows as
  overpaid and staff must sort out the refund themselves. No card machine or EPOS integration, no printed receipts,
  no end-of-day report.
- No kitchen printer support. Admin can't upload dish pictures yet.
- QR codes on the Admin page and the web fonts need internet.
- Tested in desktop Chrome only, not yet on real phones, handhelds or printed QR codes.
