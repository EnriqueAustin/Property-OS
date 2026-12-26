# Channex channel-manager integration

PropertyOS connects to OTAs (Booking.com, Airbnb, Expedia, and ~100 others)
through **[Channex.io](https://channex.io)**, an "Open Channel Manager" partner,
rather than certifying a direct XML/API connection with each OTA. Direct OTA
connectivity takes months of per-channel certification; Channex gives one ARI
(Availability, Rates, Inventory) feed out and one booking-revision feed back.

**Free tier:** the existing **iCal** channel type stays the free option (one-way
calendar sync, no rate push). Channex is the paid, two-way tier.

---

## 1. Accounts and whitelabel

1. Sign up for a Channex account (start on **staging**: https://staging.channex.io).
2. For production, apply for a **partner / whitelabel account** so each
   PropertyOS customer is a Channex "property" under PropertyOS's group, billed
   to PropertyOS, not to the end customer. This also lets us embed the Channex
   OTA-connection UI under our own brand.
3. Get your **API key** from Channex (Settings -> API keys). Each request sends
   it in the `user-api-key` header.

## 2. Server configuration (env vars)

| Variable | Default | Notes |
|---|---|---|
| `CHANNEX_API_URL` | `https://staging.channex.io/api/v1` | Set to `https://app.channex.io/api/v1` in production. |
| `CHANNEX_API_KEY` | _(empty)_ | Required. Integration is disabled with a clear error when unset. |
| `CHANNEX_WEBHOOK_SECRET` | _(empty)_ | Shared secret for the inbound webhook. The webhook endpoint **refuses all calls** until this is set. |
| `CHANNEX_TIMEOUT_MS` | `20000` | Per-request timeout. |
| `CHANNEX_MAX_RETRIES` | `4` | Retries on HTTP 429 / 5xx / network errors with exponential backoff. |
| `CHANNEX_BACKOFF_BASE_MS` | `1000` | Base backoff; grows 1x, 2x, 4x... capped at 15s, plus jitter. |

## 3. Per-property setup (dashboard)

Dashboard -> Channels -> add a channel of type **Channex**, then open its
**Channex Setup** page (`/dashboard/channels/channex`):

1. **Link the Channex property.** Either let PropertyOS create a new Channex
   property from the PropertyOS property details, or paste an existing Channex
   `property_id` to link it. The id is stored on `channels.channex_property_id`.
2. **Map room types.** Add a channel mapping per PropertyOS room type (same UI
   as other channels). Then **Provision room types**: PropertyOS creates a
   matching Channex room type and a primary rate plan for each unlinked mapping
   and stores `channel_mappings.channex_room_type_id` / `channex_rate_plan_id`.
3. **Connect OTAs in Channex.** In the Channex dashboard, connect Booking.com /
   Airbnb / Expedia to the mapped room types and rate plans. (Whitelabel can
   surface this inside PropertyOS later.)
4. **Full sync.** Click **Full sync** to push the next 365 days of availability
   and rates. After that, availability is pushed automatically whenever a
   PropertyOS booking is created, modified, or cancelled.

## 4. How sync works

### Outbound ARI (PropertyOS -> Channex -> OTAs)
- **Availability** is the count of active rooms of a type minus rooms that are
  booked / blocked / in maintenance on each date, pushed to `POST /availability`
  in batches of 100, with contiguous equal days compressed into date ranges.
- **Rates** are the room-type base price adjusted by the channel's rate markup
  (or a per-mapping rate override), pushed to `POST /restrictions`.
- Triggered by `booking.created` / `booking.modified` / `booking.cancelled`
  events (only for bookings that originate inside PropertyOS — direct, walk-in,
  phone, manual) and by the on-demand **Full sync**.
- _Follow-up:_ rates are currently flat across the sync window. Per-date rate
  periods (`rate_periods`) and stay restrictions (min-stay, CTA/CTD) are not yet
  pushed. See `channex.service.ts` `pushAri`.

### Inbound bookings (OTAs -> Channex -> PropertyOS)
- **Webhook:** Channex calls `POST /channels/channex/webhook` with the shared
  secret in the `x-channex-secret` header. On any booking event
  PropertyOS re-pulls the authoritative **booking-revisions feed** rather than
  trusting the webhook body.
- **Polling fallback:** `POST /properties/:propertyId/channels/:channelId/channex/poll`
  pulls the feed on demand; wire it to a cron if webhooks are unavailable.
- Each revision is translated to a PropertyOS booking via `BookingsService`:
  - `new` -> create a booking (an available room of the mapped type is chosen).
  - `modified` -> cancel the prior booking and create a fresh one.
  - `cancelled` -> cancel the PropertyOS booking.
- **Idempotency:** every revision is recorded in `channex_revisions` keyed by
  `revision_id`; replays and overlapping webhook/poll deliveries are processed
  exactly once. The `unique_id` -> PropertyOS `booking_id` mapping lets later
  modify/cancel revisions find the local booking.
- **Overbooking:** if no room of the mapped type is free (the Postgres GiST
  exclusion constraint would reject the insert), the revision is marked
  `failed` with a conflict and logged. _Follow-up:_ raise a `SmartAlert` — see
  "Open items" below.

## 5. API endpoints added

All under the existing channels controller base; admin routes use `PropertyGuard`
+ `CHANNELS_MANAGE`:

- `POST /properties/:propertyId/channels/:channelId/channex/provision-property`
- `POST /properties/:propertyId/channels/:channelId/channex/provision-mappings`
- `POST /properties/:propertyId/channels/:channelId/channex/full-sync`
- `POST /properties/:propertyId/channels/:channelId/channex/poll`
- `GET  /properties/:propertyId/channels/:channelId/channex/logs`
- `POST /channels/channex/webhook` (public, shared-secret protected)

## 6. Certification notes

- Develop and test entirely against **staging** with Channex test properties.
- Channex certification (required before going live with Booking.com/Expedia via
  Channex) checks: ARI push correctness (availability never oversells, rate and
  currency correct), booking pull including modifications and cancellations,
  and webhook reliability (ack every revision). Our `channex_revisions` ledger
  and the ack step in `pollRevisions` satisfy the "process each revision once
  and acknowledge" requirement.
- Endpoints/payload fields we could not confirm against a live account are
  marked `TODO(verify-api)` in `channex.client.ts` — verify these against the
  current Channex API docs during certification:
  - list filter key (`filter[property_id]`),
  - `POST /availability` and `POST /restrictions` `{ values: [...] }` shape,
  - `GET /booking_revisions/feed` path and `POST /booking_revisions/:id/ack`,
  - webhook resource shape and event names.

## 7. Open items / follow-ups

- Push per-date rate periods and stay restrictions (min-stay, CTA/CTD), not a
  flat window rate.
- Raise a `SmartAlert` on overbooking conflicts. The current `AlertsService`
  only exposes a private `createAlertIfNew` and its `AlertType` enum has no
  overbooking type, so PropertyOS logs + records a failed revision instead. Add
  an `AlertType.OVERBOOKING`, make a public `createAlert`, export it, and inject
  `AlertsService` into `ChannexService`.
- Schedule `pollRevisions` on a distributed-lock cron as a webhook backstop.
- Register the webhook automatically on provisioning via `client.createWebhook`
  once the callback URL and event mask are confirmed.
