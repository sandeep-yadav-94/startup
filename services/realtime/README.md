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

## Native Android push notifications

The Android app registers its FCM token with the authenticated endpoints `POST /api/v1/push/fcm-tokens` and `DELETE /api/v1/push/fcm-tokens`. The realtime service stores each device token separately and sends FCM alongside Web Push for new merchant orders and available rider requests.

Configure Firebase Admin credentials on the realtime Render service using exactly one of these options:

- `FIREBASE_SERVICE_ACCOUNT_JSON`: the complete Firebase service-account JSON contents as a secret environment variable.
- `FIREBASE_SERVICE_ACCOUNT_PATH`: the absolute path to a Render Secret File containing the service-account JSON. For a Secret File named `firebase-service-account.json`, set this to `/etc/secrets/firebase-service-account.json`.

Prefer the Secret File option. Never put the service-account JSON/private key in the frontend, APK, or Git repository. The Firebase service account must belong to the same Firebase project as the Android app's `google-services.json`.

The Android app creates the `pronex_orders_channel` channel with the bundled `order_alert.mp3` sound. Android channel sound is controlled by the device's notification-channel settings; users can change it, and Android does not replace an already-created channel's sound when the app is upgraded.
