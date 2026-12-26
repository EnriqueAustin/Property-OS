# WhatsApp (Meta Cloud API)

PropertyOS sends guest WhatsApp messages through the **Meta WhatsApp Cloud API**
(`graph.facebook.com/<version>/<PHONE_NUMBER_ID>/messages`). Business-initiated
messages must use **pre-approved template messages** — you submit these templates
to Meta once, they get approved, and PropertyOS fills in the variables at send
time.

When the environment variables below are not set, the provider stays a no-op
stub (it logs and returns `success: false`) so local/dev installs keep working.

## Environment variables

| Variable | Required | Notes |
|---|---|---|
| `WHATSAPP_PHONE_NUMBER_ID` | yes | From the WhatsApp number in Meta Business. Enables sending. |
| `WHATSAPP_ACCESS_TOKEN` | yes | System-user (permanent) token with `whatsapp_business_messaging`. |
| `WHATSAPP_API_VERSION` | no | Graph API version. Defaults to `v20.0`. |
| `WHATSAPP_VERIFY_TOKEN` | yes (webhook) | Arbitrary string; must match the token entered in Meta's webhook config. |
| `WHATSAPP_APP_SECRET` | yes (webhook) | App secret used to verify the `X-Hub-Signature-256` HMAC on incoming callbacks. |
| `WHATSAPP_TEMPLATE_LANG` | no | Default template language code. Defaults to `en`. |
| `WHATSAPP_TEMPLATE_<KEY>` | no | Override the Meta template name for a given logical key (see below). |

## Phone numbers

Guest numbers are normalised to E.164 before sending
(`0821234567` → `+27821234567`, SA assumed). Invalid numbers are rejected
without an API call.

## POPIA consent

Transactional messages (booking confirmation, cancellation, payment, check-in
instructions) are operationally necessary and are sent without a marketing
consent check. **Marketing** messages must first pass
`NotificationsService.hasWhatsappMarketingConsent(propertyId, guestId)`, which
requires an active `MARKETING_WHATSAPP` `GuestConsent`.

## Templates to submit to Meta

Each logical key maps to a Meta template name. By default the key is used as the
template name; override with `WHATSAPP_TEMPLATE_<UPPER_KEY>`. Body placeholders
are **positional** (`{{1}}`, `{{2}}`, …) in the order listed.

| Logical key | Type | Body params (in order) |
|---|---|---|
| `booking_confirmation` | transactional | 1 guest_name, 2 property, 3 ref, 4 check_in, 5 check_out |
| `booking_cancellation` | transactional | 1 guest_name, 2 property, 3 ref |
| `check_in_info` | transactional | 1 guest_name, 2 property, 3 check_in, 4 check_in_time, 5 address, 6 wifi (opt), 7 directions (opt) |
| `payment_link` | transactional | 1 guest_name, 2 property, 3 ref, 4 amount, 5 payment_url |
| `pre_arrival` | transactional | 1 guest_name, 2 property, 3 check_in |

Example Meta template body for `booking_confirmation`:

> Hi {{1}}, your booking at {{2}} is confirmed. Reference {{3}}, check-in {{4}},
> check-out {{5}}. We look forward to hosting you!

## Webhook

Configure the Meta webhook callback URL to `https://<api-host>/webhooks/whatsapp`
and set the verify token to `WHATSAPP_VERIFY_TOKEN`.

- `GET /webhooks/whatsapp` — verification handshake (echoes `hub.challenge`).
- `POST /webhooks/whatsapp` — delivery statuses. The body's HMAC is verified
  against `WHATSAPP_APP_SECRET` via `X-Hub-Signature-256`; `sent` / `delivered` /
  `read` / `failed` update the matching notification (matched by the stored
  message id in `provider_ref`).

> **Bootstrap note:** strict signature verification needs the raw request body.
> Start Nest with `NestFactory.create(AppModule, { rawBody: true })` so
> `req.rawBody` is populated; otherwise the controller falls back to
> re-serialising the parsed JSON, which only matches canonical payloads.
