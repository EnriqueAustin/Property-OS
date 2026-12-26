# Build plan

**Who for:** independent places with 3 to 15 rooms, run by the owner.
**First job, done properly:** an enquiry becomes a quote, a paid deposit, a booking and a check-in, without retyping.
**Not now:** portfolio, AI pricing, app store, more accounting providers.

Rules for every package: work on `build/guesthouse-overhaul`; deploy nothing; no security details in commits; use tokens and components from `apps/web/DESIGN.md`; keep money in cents and dates as `YYYY-MM-DD` strings in the property's timezone; test at 1440px and 390px as each role.

## Order

| Pkg | What | Needs | Can run with |
|---|---|---|---|
| A1 | Isolation tests over every route | - | A2, B1 |
| A2 | Correct dates and figures | - | A1, B1 |
| B1 | Design tokens, components, navigation | - | A1, A2 |
| C1 | Holds, enquiries and quotes: API | A1 | B1 |
| C2 | Enquiry and quote screens | B1, C1 | C3, D1 |
| C3 | Guest quote, booking and payment pages | B1, C1 | C2, D1 |
| D1 | Today, Calendar, Bookings, Front desk | B1, A2 | C2, C3 |
| D2 | Money screens | B1 | D3, D4 |
| D3 | Rooms, rates, channels | B1 | D2, D4 |
| D4 | Settings, staff, housekeeping, remaining | B1 | D2, D3 |
| D5 | Public site, sign-in, setup | B1 | D2-D4 |
| E1 | Whole-journey browser test, review, after screenshots | all | - |

## Packages

### A1 Isolation tests
- **Files:** `apps/api/test/**`, services only where a test fails.
- **Done when:** the suite lists every route from the running app; one that takes an id and has no test fails the build; a missing database fails CI instead of skipping.

### A2 Dates and figures
- **Files:** `apps/api/src/common/dates.ts`, `properties.service.ts`, `reports.service.ts`, `housekeeping.service.ts`, `guests.service.ts`, `alerts.service.ts`, `seed.ts`.
- **Done when:** dashboard, front desk and portfolio agree on today's arrivals with the server on UTC and on Africa/Johannesburg; money figures state their period and what they count; demo data has arrivals and departures today.

### B1 Design base
- **Files:** `apps/web/app/globals.css`, `app/layout.tsx`, `app/components/ui/**`, `app/components/shell/**`, `app/dashboard/layout.tsx`.
- **Done when:** 33 menu items become at most 8 destinations by role; phones get list rows instead of cut-off tables; every control has hover, focus, disabled and loading states and is at least 44px tall on touch; light and dark pass 4.5:1.

### C1 Holds, enquiries, quotes (API)
- **Files:** new `modules/enquiries/**`, one migration, `bookings-cleanup.service.ts`, `payments.service.ts`, payment settings.
- **Rules:** booking gains `hold_expires_at`. Card keeps 30 minutes; choosing EFT holds for the property's EFT hours (default 48). An enquiry moves new, quoted, accepted, booked, or lost. A quote has an expiry, a private link and a price fixed when sent. Accepting creates one pending booking, even if pressed twice, and fails kindly if the room has gone.
- **Done when:** tests cover double accept, expired quote, room taken, EFT hold expiry, late payment and another property's enquiry.

### C2 Enquiry and quote screens
- **Files:** `app/dashboard/enquiries/**`.
- **Done when:** a phone enquiry can be logged and quoted in under a minute; the quote can be sent by email or opened in WhatsApp with the message filled in (no WhatsApp account needed); follow-ups due today are shown.

### C3 Guest pages
- **Files:** `app/book/[slug]`, `app/quote/[token]`, `app/pay/[ref]`, `app/guest`, `app/guestbook/[slug]`.
- **Done when:** the page says "confirmed" only when it is; EFT shows bank details, reference and the hold deadline; extras come after the guest's details; errors say what to fix.

### D1 to D5 Screens
- **Files:** the routes named above; no two packages share a route.
- **Done when:** each screen uses the shared components, has loading, empty and error states, never scrolls sideways at 390px, and has a before and after screenshot.

### E1 Whole journey
- **Done when:** a script takes one guest from enquiry to check-in through the browser, and all earlier suites pass.

## Only Austin can do

1. Talk to 5 to 10 owners about how they quote and collect deposits. This tests the main bet.
2. Decide prices: the site says R299/R699/R1 499, the go-to-market document says R499/R899.
3. Decide whether a sole owner may approve their own refunds. Today they can't.
4. Open accounts and add keys: Resend with a verified domain, PayFast live, WhatsApp Business, Channex.
5. Get the legal pages checked and register the POPIA Information Officer.
6. Choose hosting, and approve any deployment, push or merge.
