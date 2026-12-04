# Next version: server ordering, table access and admin control

Written 2026-11-27 from the owner's request. **Status: not built yet.** Nothing in the app has changed for this.

## 1. What was asked

1. **Servers can take orders** at a table.
2. **One person per table at a time**, so two people can't spoil the same order.
3. When taking an order, the app asks **how many people** are at the table.
4. On the table's **first order**, the app asks about **allergies**. The server can only continue after clicking Yes.
5. If the table **really has an allergy**, the **manager takes the order**.
6. After taking the order, the server has time to **check it with the table and change it**.
7. The server then **sends** it, and the **kitchen receives** it.
8. After sending, **only the admin can change** what was ordered. The server can't.
9. The server **can still add more food** to the table.
10. Admins have special access to **delete orders from a table** if they want.
11. Foods have a **modification table** (options), so changing a dish is easy for the server.

## 2. Server flow

1. Server signs in with their own PIN and sees the table list: free, in use (by whom), or open.
2. Server opens a table. The table is now locked to them.
3. Enter the number of people.
4. First order only, allergy question:
   - **"Asked, no allergy"**: the server continues.
   - **"Has an allergy"**: the server is stopped. A manager signs in, records the allergy and takes the order.
5. Add dishes and pick modifications. Nothing goes to the kitchen yet (draft).
6. Review with the table. Change or remove anything.
7. **Send to kitchen**, with one confirm step. The lines are now fixed for the server.
8. Later extras: open the table again, add dishes, review, send. The kitchen ticket says **ADDITION**.
9. When the bill is paid, the table closes. The next visit asks people and allergies again.

## 3. Who can do what

| Action | Server | Manager | Admin | Kitchen |
|---|---|---|---|---|
| Open a table, enter number of people | Yes | Yes | Yes | No |
| Take an order, no allergy | Yes | Yes | Yes | No |
| Take an order, allergy table | No | Yes | To decide | No |
| Change a draft before sending | Yes (lock holder) | Yes | Yes | No |
| Add more food after sending | Yes | Yes | Yes | No |
| Change or delete sent food | No | To decide | Yes | No |
| Force-release a locked table | No | Suggested | Yes | No |
| Move an order to Preparing / Ready | No | Yes | Yes | Yes |
| Edit menu, prices, modifications, staff | No | No | Yes | No |

The server must check every rule. Hiding a button is not enough.

## 4. What the app does today, and what must change

| Today | Needed |
|---|---|
| One shared `STAFF_PIN` for staff, kitchen and admin (empty = demo mode) | A login per person with a role; PINs stored hashed, never in code |
| A staff "counter order" can pick a table | A table screen for servers |
| No table visit or lock | A table visit with lock holder, number of people and allergy answer |
| An order is sent as soon as it is placed | Draft, review, then send; extras as further rounds |
| Sent orders can't be edited; they can be cancelled with a reason | Admin can edit or delete single lines |
| Free-text note per line | Modification options per dish, plus the note |
| Customers order by QR and it goes straight to the kitchen | Decide (question 1) |

### Data to add

- `Staff`: id, name, role (`server`, `manager`, `admin`, `kitchen`), PIN hash, active.
- `TableVisit`: id, table, people, allergy answer and details, who recorded it, lock holder, lock expiry,
  opened and closed times.
- `Order`: belongs to a visit; round number; new `draft` status before `new`.
- `ModifierGroup` and `Modifier`: name, price change in pence (can be 0), which dishes, required or optional,
  how many may be picked. Order lines store a snapshot of name and price.
- `ChangeLog`: who, when, what changed, reason. Used for admin edits, deletes and forced unlocks.

## 5. Rules to build in

- **Lock:** only the holder can edit a table's draft. Others see "In use by <name>". The lock ends after sending,
  on leaving the table, or after a quiet period (suggest 10 minutes). The draft stays with the table.
- **Allergy:** a table with an allergy is marked on every screen and every kitchen ticket, including extras.
  The app **does not replace** talking to the customer and kitchen; it is not an allergy-safety system.
- **After sending:** an admin change shows on the kitchen screen as **CHANGED** or **REMOVED** until acknowledged.
  Warn the admin if the food is already being prepared or served.
- **Delete:** remove the line from the bill and kitchen, ask for a reason, keep a record in the change log.
- Double taps and retries must not send the same round twice.

## 6. Questions to decide before building

| # | Question | Suggested answer |
|---|---|---|
| 1 | Do customers still order by QR code? It would skip the people and allergy checks and the table lock. | Make the QR menu view-only |
| 2 | Are "manager" and "admin" the same person? | Two roles; the manager can also take allergy orders |
| 3 | What does "server clicks yes" mean? | "Yes, I asked, and there is no allergy" |
| 4 | Should a deleted order leave a hidden record? | Yes |
| 5 | Must extras for an allergy table also go through the manager? | Yes |
| 6 | Can a modification cost extra? | Yes, default £0.00 |
| 7 | Do counter orders (no table) ask about allergies? | Yes, but not the number of people |

## 7. Build order

| Step | Work | Done when |
|---|---|---|
| 1 | Staff logins and roles | A server can't open admin pages or admin API calls |
| 2 | Table visit, lock, number of people, allergy gate | A second server is refused; an allergy table refuses a server |
| 3 | Draft, review, send, add more | Kitchen sees nothing before Send; extras arrive as ADDITION |
| 4 | Admin edit and delete, change log, kitchen flags | A server's edit of sent food is refused by the server code |
| 5 | Modification table | Picked options and prices appear on bill and kitchen ticket |
| 6 | Test | API tests for each rule, two devices at once, iPad and phone |

Step 1 comes first because the other rules depend on knowing who is signed in.

## 8. Current state for whoever picks this up

- Run: `npm start` (http://localhost:3000). Noodle-bar version: `npm run start:noodle` (port 3001). Node 22 or later.
- Both versions share the same code, so these features will apply to both.
- The noodle-bar version **keeps its drawings** for now.
- Tested and untested items for the current app: `FOLLOW-UP.md`. Limits: `README.md`.
- Still demo-grade: file storage, no HTTPS, not tested on a real phone or iPad.
