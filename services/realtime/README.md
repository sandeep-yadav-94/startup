# Realtime service

## Background order notifications

The realtime service sends Web Push notifications for new merchant orders and nearby rider requests. Push subscriptions are stored in the shared `startup` MongoDB database.

Configure these environment variables on the realtime service:

- `MONGO_URI`: the same MongoDB connection string used by the other services.
- `JWT_SEC`: the JWT signing secret used by the auth service.
- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`: generate a matching pair with `npx web-push generate-vapid-keys`.
- `VAPID_SUBJECT`: a contact URI such as `mailto:your-support-email@example.com`.

The existing `INTERNAL_SERVICE_KEY` must also match the business and rider services so their order events can reach realtime. Users enable background alerts from the merchant bookings or rider dashboard; the browser will ask for notification permission.

If the push settings are missing, the Socket.IO service continues running, but the push setup endpoint reports that background alerts are unavailable.
