# System audit, 26 December 2026

Tested on a fresh demo database (Seaside Guesthouse, 12 rooms) in a real browser, as owner, front desk, housekeeping and guest, at 1440px and 390px. **Tested** means seen happening in the running app. **Read** means found in code only. Competitor facts and sources are in [COMPETITORS.md](COMPETITORS.md).

## Verdict

The engine is broad and mostly sound: 793 unit tests pass, migrations build an empty database, and double booking is blocked by the database itself. The product around it is not ready for a paying guest house. It is organised by feature (33 menu items), not by an owner's day, and the path from "a guest is interested" to "the deposit is in the bank" breaks for the most common South African payment method.

## What breaks the job

| # | Finding | How known | Effect |
|---|---|---|---|
| 1 | A direct booking awaiting an EFT deposit is cancelled after 30 minutes. EFTs can take a day or two. | Read (`bookings-cleanup.service.ts`) | The room is released, then the money arrives |
| 2 | The guest page says "Booking Confirmed!" while the booking is only pending | Tested | The guest stops worrying and never pays |
| 3 | There is no enquiry or quote. Interest by WhatsApp, phone or email has nowhere to go until it is a booking | Tested and read | Quotes and follow-ups live in the owner's head |
| 4 | On a phone, the room step has no "book" button. Tapping a price is the only way on | Tested | Lost bookings |
| 5 | Ten extras sit between choosing a room and the guest's details | Tested | Long scroll before the form |
| 6 | The final button is greyed out with no reason when "Confirm email" is empty | Tested | Guest is stuck |

## What makes the numbers untrustworthy

| # | Finding | How known |
|---|---|---|
| 7 | Dashboard shows 0 check-ins today, Portfolio shows 2. The API turns dates into UTC, so on a server set to South African time each date slips back a day | Tested, cause read |
| 8 | Reports shows "Avg Booking Value" twice with different answers (R7 552 and R1 912,92) | Tested |
| 9 | "Revenue" has no period, and silently switches to booking value when no payments exist | Tested, cause read |
| 10 | Housekeeping shows negative average times (-4800m) | Tested; caused at least partly by demo data |
| 11 | Payments says "check-in in -2 days" | Tested |
| 12 | "Repeat" badge on guests with 0 or 1 stays | Tested |
| 13 | Refunds show "ZAR 500" and US-style dates; other pages show "R 500,00" and "26 Dec 2026" | Tested |

## Daily use

| # | Finding | How known |
|---|---|---|
| 14 | A few quick page loads signed every user out; a failed load sent an owner to the setup wizard | Tested. **Fixed in this branch** |
| 15 | Home opens on lifetime totals and past bookings, not on who arrives, leaves or owes money | Tested |
| 16 | Calendar opens on the 1st, so late in the month today is off screen. On a phone it shows about two days | Tested |
| 17 | Tables are cut off on phones: bookings, guests, invoices and payments hide the amount and status | Tested |
| 18 | Front desk staff and housekeepers get the owner's home screen | Tested |
| 19 | The cookie notice covers a fifth of a phone screen, including inside the signed-in app | Tested |
| 20 | Housekeeping loads a staff list it isn't allowed to see and gets an error | Tested |
| 21 | Many inputs have no label for screen readers; several controls are under 32px tall | Tested |

## Against the alternatives

- **NightsBridge** is the one to beat: from R660 a month ex VAT for 1 to 5 rooms and R715 for 6 to 9, with channel manager, app and local support, and rated 4.8 on Capterra. It sends deposit links and offers WhatsApp chat. We found no quote step in anything it publishes.
- **We can't match** its channel reach today. Booking.com, Airbnb and LekkeSlaap need outside agreements or a channel partner.
- **Where there is room:** enquiry to paid deposit in one thread, with PayFast and EFT treated as normal. This is a reasoned bet, not proven demand. Nobody has interviewed owners yet, and that should happen before launch.
- **Learn from modern tools:** an inbox near the front, payment links inside the conversation, check-in by link instead of an app.

## Old documents checked against the code (read, not tested)

| Document | State |
|---|---|
| SAAS-READINESS-AUDIT.md | Mostly out of date; the October security items have code fixes. Isolation is being re-proven with tests |
| FIX-PLAN.md | Mostly done; 17 silent error handlers remain in the web app |
| docs/08 | Prices (R499/R899) disagree with the site and code (R299/R699/R1 499) |
| docs/11 | Badly stale. Promo codes, rate plans, multi-room, payment links, exports and reviews are listed as missing but exist. Real-time channel updates are listed as working and are not |

## Not checked

Real PayFast, Resend, WhatsApp, Channex and accounting accounts; load; a full screen-reader pass; deployment and backup restore; competitors hands-on.
