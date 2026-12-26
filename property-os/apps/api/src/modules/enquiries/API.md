# Enquiries, quotes and holds: API

All paths start with `/api`. Success: `{ "success": true, "data": ... }` (lists add `meta`).
Failure: `{ "success": false, "error": { "code", "message", "details"? } }`. For 400s from form checks, `message` is
"Validation failed" and `details` is a list of sentences to show. Otherwise show `message` as it is.
Stay dates are `YYYY-MM-DD`; moments are ISO UTC; money is a number in rand.

## Staff: `/properties/:propertyId/enquiries`

Reading needs `bookings:view` + `guests:view`; everything else needs `bookings:manage`. Housekeeping gets 403.

| Route | Body or query | Returns |
|---|---|---|
| `GET /` | `status`, `followUp=due`, `search`, `page`=1, `limit`=20 (max 100) | list |
| `POST /` | Enquiry fields; `guestName` and `channel` required | Detail (no `share`) |
| `GET /:id` | - | Detail with `share` |
| `PATCH /:id` | Any enquiry fields. `null` clears, leaving out keeps | Detail (no `share`) |
| `POST /quote-preview` | `roomTypeId, checkIn, checkOut, guestCount, ratePlanId?` | Preview |
| `POST /:id/quotes` | Preview fields + `total?, depositAmount?, note?, validForDays?` (1-60, default 3) `, sendEmail?` (default true) | Detail with `share` and `emailed` |
| `POST /:id/lost` | `{ "reason"?: string }` | Detail |
| `POST /:id/reopen` | `{}` | Detail |

Enquiry fields: `guestName, channel, email, phone, message, checkIn, checkOut, guestCount, roomTypeId, followUpOn`.
`channel`: `website | whatsapp | email | phone | walk_in | other`.
`status`: `new | quoted | accepted | booked | lost`. Only the server sets it. `accepted` means booked but the deposit is
still owed; `booked` means confirmed. If the hold runs out, an accepted enquiry goes back to `quoted`.

List: `data` is Enquiry[] each with `latestQuote: Quote | null`;
`meta: { page, limit, total, totalPages, counts: { new, quoted, accepted, booked, lost }, followUpsDue }`.

```jsonc
// Detail
{
  "id": "uuid", "status": "quoted", "channel": "whatsapp", "guestName": "Thandi Mokoena",
  "email": null, "phone": "082 123 4567", "message": null,
  "checkIn": "2027-01-25", "checkOut": "2027-01-27", "guestCount": 2,
  "roomType": { "id": "uuid", "name": "Garden Room" },        // or null
  "followUpOn": "2027-01-02", "followUpDue": false, "lostReason": null, "createdAt": "...", "updatedAt": "...",
  "quotes": [{                                                 // newest first
    "id": "uuid", "state": "open",                             // open | accepted | expired | replaced | withdrawn
    "roomType": { "id": "uuid", "name": "Garden Room" }, "ratePlanId": null,
    "checkIn": "2027-01-25", "checkOut": "2027-01-27", "nights": 2, "guestCount": 2, "currency": "ZAR",
    "suggestedTotal": 2000, "total": 1800.5, "depositAmount": 900.25, "note": null, "terms": "Free cancellation...",
    "sentAt": "...", "emailedTo": null, "expiresAt": "...", "acceptedAt": null, "bookingId": null
  }],
  "booking": { "id": "uuid", "referenceNumber": "K7QX-92PM", "status": "pending", "holdExpiresAt": "...", "depositAmount": 900.25 }, // or null
  "share": { "quoteId": "uuid", "link": "https://.../quote/<token>",
             "whatsapp": { "message": "Hi Thandi...", "url": "https://wa.me/27821234567?text=..." } },  // null when no quote is live
  "emailed": false                                             // only from POST /:id/quotes
}
```

With no usable phone number the WhatsApp URL has none, and WhatsApp asks who to send it to.

```jsonc
// Preview
{ "roomType": { "id": "uuid", "name": "Garden Room" }, "nights": 2, "currency": "ZAR", "suggestedTotal": 2000,
  "depositAmount": 1000, "tourismLevy": 0, "available": true, "freeRooms": 1, "restrictions": [] }
```

`restrictions` lists reasons (such as minimum stay) that will make sending fail. Sending errors: 400 for restrictions or a
deposit above the total; 403 if `total` differs from the suggested price without `payments:manage`; 409 if no room is free,
or the enquiry is lost, accepted or booked. A new quote replaces the earlier one.

## Guest (no sign-in, rate limited)

**`POST /public/properties/:slug/enquiries`** (5 a minute): `guestName` plus `email` or `phone`; optional `message,
checkIn, checkOut, guestCount, roomTypeId`. Add a visually hidden `website` input with `tabindex="-1"` and
`autocomplete="off"`; send whatever it holds. Returns 201 `{ "received": true }`. 404 if the property is not published.

**`GET /public/quotes/:token`** (30 a minute). 404 for an unknown link; every other state is 200, so read `state`.

```jsonc
{ "state": "open", "available": true,       // available is only ever true while open
  "property": { "name", "slug", "location", "phone", "email", "logoUrl", "coverImageUrl", "checkInTime", "checkOutTime" },
  "room": { "name", "description", "photos": [] },
  "checkIn": "2027-01-25", "checkOut": "2027-01-27", "nights": 2, "guestCount": 2, "currency": "ZAR",
  "total": 1800.5, "depositAmount": 900.25, "balanceAmount": 900.25, "tourismLevy": 0,   // levy is on top of total
  "note": null, "terms": "...", "expiresAt": "...",
  "booking": null }                         // when accepted: { referenceNumber, status, holdExpiresAt }
```

**`POST /public/quotes/:token/accept`** (10 a minute): `{ firstName, lastName, email, phone?, specialRequests?,
acceptTerms: true, marketingConsent? }`. Safe to repeat: it returns the same booking.

```jsonc
{ "referenceNumber": "K7QX-92PM", "status": "pending", "holdExpiresAt": "...", "checkIn": "...", "checkOut": "...",
  "currency": "ZAR", "total": 1800.5, "depositAmount": 900.25,
  "guestSession": { "token": "...", "bookingId": "uuid", "referenceNumber": "K7QX-92PM", "expiresIn": "2h" },
  "accessLinkEmailed": false }
```

- `guestSession` is the same session the emailed link gives: send it as `Authorization: Bearer` and go to payment.
- It is `null` for a returning guest. When `accessLinkEmailed` is true, tell them to open the link we emailed to pay.
- `status` is `confirmed` straight away only when no deposit is due. Never say "confirmed" while it is `pending`.
- 409: the room has gone. 410: expired, replaced or withdrawn. Show `message` for both.

## Holds

A pending direct booking keeps its room for 30 minutes. Choosing EFT extends that once, to the property's EFT hours, and
never past the arrival day. `status`, `holdExpiresAt` and `depositAmount` are now in the responses of `POST /public/bookings`,
`GET /public/bookings/details` and `POST /public/payments/initiate`; `POST /public/bookings/lookup` has the first two.
`holdExpiresAt` is null when no timer applies. Initiating payment on a cancelled booking returns 409.

`PATCH /properties/:propertyId/payment-settings` takes `eftHoldHours` (1 to 168); GET returns it as `eft_hold_hours`.
Confirming an EFT or recording a payment on a booking whose hold ran out brings the booking back if the room is free,
otherwise returns 409 and records nothing. Show that message to staff: it says what to do.
