# RestaurantFlow — follow-up

**Next version (requested 2026-11-27, not built):** server ordering, table lock, allergy check and admin control.
See [FOLLOW-UP-server-ordering.md](FOLLOW-UP-server-ordering.md).

Last updated: 2026-11-26. The MVP code is written, tested by API and clicked through in the desktop browser pane.
Real-device testing is still to do.

## What was tested (passed)

API tested with `curl` against a temporary server (temporary data folder, not the real `data/`):

- [x] Valid table order created with order number #1001, correct snapshots and total (£34.85).
- [x] Browser-sent prices are ignored; prices come from the server.
- [x] Sold-out item rejected (`SOLD_OUT`), also after staff toggled an item to sold out.
- [x] Inactive table (T07) rejected; unknown table rejected.
- [x] Quantity 0 rejected; customers can't create "counter" orders; staff can.
- [x] Same `clientRequestId` sent twice returns the same order (no duplicate).
- [x] Status rules: New → Served blocked; New → Accepted → Preparing → Ready → Served works.
- [x] Cancel without a reason rejected; with a reason works.
- [x] Payment marked Paid; long-poll returns within ~1 s of the change.
- [x] Editing a menu item's name/price doesn't change past orders.
- [x] Orders still there after a server restart.
- [x] With `STAFF_PIN` set: staff/admin API blocked without sign-in, wrong PIN rejected, correct PIN works.
- [x] Path traversal (`/../server.js`) returns 404. All pages return 200.
- [x] All JS files pass `node --check`.

## Browser pane test (passed)

Phone width 375px:
- [x] Menu, category pills, add dialog with quantity and note, basket bar, cart, review, place order.
- [x] Double-tapping "Place order" created one order only. Note text containing HTML is shown as plain text.
- [x] Order page updated by itself when staff / kitchen changed status and payment.
- [x] Item sold out while in the cart: order rejected, line highlighted, customer asked to remove it.
- [x] No table, unknown table and inactive table messages.

iPad width (768px, kitchen at 1024×768):
- [x] Staff: new-order highlight, accept, record payment, mark served, cancel with reason, completed list.
- [x] Staff: counter order with a note; mark an item sold out.
- [x] Kitchen: start preparing, ready, ticket moves between columns.
- [x] Admin: add / edit / delete category and item, bad price rejected, add table, duplicate ID rejected, deactivate table.
- [x] QR codes draw; one was decoded and gave the correct table URL.
- [x] PIN sign-in: wrong PIN rejected, correct PIN opens the screen.
- [x] Server stopped: "Offline — retrying…"; after restart the staff screen returns to sign-in.

Fixed during this test: category pill spacing and underline, toast covering the basket bar, cart buttons
stacking / overflowing on phones, counter-order summary falling below the menu on iPad portrait,
kitchen item wrapping, cramped Admin item table on iPad, and a possible brief "Offline" flash on refresh.

## Not tested yet (do next)

- [ ] **Real iPhone** (Safari) scanning a printed QR code over shop Wi-Fi, including safe area and keyboard.
- [ ] **Real iPad** Safari for staff and kitchen.
- [ ] Two or three physical devices at once to see live updates across devices.
- [ ] **Print** QR codes: check that only the QR cards print and page breaks are sensible.
- [ ] Sound beep on a new order (tap "Sound on" first; iPad Safari may block audio).
- [ ] The native pop-ups: "Edit note" prompt and the Delete confirmations (they were bypassed in testing).
- [ ] Kitchen "waiting long" warning after 20 minutes, and "Recent completed" view.

## Visual refresh (2026-11-26)

Added dish illustrations, line icons, a hero banner, picture category pills and picture rows on all screens.
Re-checked in the browser pane: customer menu, add dialog, cart, order page (phone); staff orders and counter
order, Admin menu, start page (768px); kitchen at 1366px. Not re-checked after the refresh: Admin QR/print,
sold-out and cancelled states, PIN screen, kitchen below 1250px (pictures are hidden there).

## Stock photos (2026-11-26)

17 Unsplash photos (about 2.0 MB) added. Checked in the browser pane with no broken images: customer menu, add
dialog, cart, credits page (phone); kitchen, staff orders / counter / sold-out tabs, Admin menu, start page
(1366px). Not re-checked with photos: order status page, iPad widths, real phone, slow mobile connection.

## Noodle-bar prototype (2026-11-26)

Checked on port 3001: menu, add dialog, cart, placing order #1001 and the order page (phone); kitchen, staff,
start page, Admin tables with 5 QR codes (1366px). No console errors seen. Order #1001 was then accepted, prepared, marked ready
(kitchen) and served (staff); payment was not recorded. Not checked there: counter order, staff sold-out tab, iPad
widths, real phone, QR printing.

## Known small issues

- Dish pictures are stock photos, not the restaurant's food (see `PHOTO-SOURCES.md` for differences); no way yet
  to upload or choose a picture in Admin.
- A first menu visit downloads about 2 MB of photos; make smaller versions if that is slow on mobile data.

- Customer "Edit note" uses the browser's `prompt()` box. Works, but looks plain; replace with a small dialog if it feels wrong on iPhone.
- Staff "x min ago" refreshes every 30 s, not live.
- Admin QR library is loaded from jsDelivr without an integrity hash; consider saving a local copy into `public/vendor/` (ask before downloading).
- The computer's Wi-Fi address changed between test runs. Fix the IP in the router (or use a domain) **before** printing QR codes.

## Before a real pilot (bigger next steps)

1. **Database:** move from `data/db.json` to SQLite (one shop) or Supabase/Postgres (if hosted). Keep the same `server/store.js` interface.
2. **HTTPS + domain:** e.g. a subdomain like `order.<your-domain>`, so QR codes don't depend on the shop's Wi-Fi IP. Write a `DEPLOY.md` for whoever hosts it (one instance only while storage is in memory/file; proxy read timeout > 30 s for long-polling).
3. **Backups** of the data file / database, and archiving old orders.
4. **Better staff accounts:** individual logins or at least separate staff/kitchen/admin PINs.
5. **Online payment** (Stripe / Square / SumUp): plug into `server/payments.js`; never store card data ourselves.
6. Nice-to-have: end-of-day sales summary, kitchen printer, "call staff" button, table QR tokens so a URL can't be guessed.

## Out of scope (by design for this version)

Delivery platforms, loyalty points, staff scheduling, inventory purchasing, multi-branch.
