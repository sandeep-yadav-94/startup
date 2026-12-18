import { sendNotification, setVapidDetails } from "web-push";
import { readFileSync } from "node:fs";
import { cert, getApps, initializeApp, type ServiceAccount } from "firebase-admin/app";
import { getMessaging, type Messaging } from "firebase-admin/messaging";
import mongoose from "mongoose";
import dotenv from "dotenv";
import PushSubscription, { FcmToken, type PushRole } from "./models/PushSubscription.js";

dotenv.config();

const vapidPublicKey = process.env.VAPID_PUBLIC_KEY;
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;
const vapidSubject = process.env.VAPID_SUBJECT;

let vapidConfigured = false;

if (vapidPublicKey && vapidPrivateKey && vapidSubject) {
  try {
    setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
    vapidConfigured = true;
  } catch (error) {
    console.error("Web Push VAPID configuration is invalid:", error);
  }
} else {
  console.warn("Web Push is unavailable until VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT are configured.");
}

const parseFirebaseServiceAccount = (contents: string): ServiceAccount => {
  const parsed: unknown = JSON.parse(contents);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Firebase service account must be a JSON object.");
  }

  const account = parsed as Record<string, unknown>;
  const projectId = account.projectId ?? account.project_id;
  const clientEmail = account.clientEmail ?? account.client_email;
  const privateKey = account.privateKey ?? account.private_key;
  if (
    typeof projectId !== "string" ||
    typeof clientEmail !== "string" ||
    typeof privateKey !== "string"
  ) {
    throw new Error("Firebase service account is missing project ID, client email, or private key.");
  }

  return {
    projectId,
    clientEmail,
    privateKey: privateKey.replace(/\\n/g, "\n"),
  };
};

const initializeFirebaseMessaging = (): Messaging | null => {
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;

  if (!serviceAccountJson && !serviceAccountPath) {
    console.warn(
      "Firebase Admin is unavailable until FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_SERVICE_ACCOUNT_PATH is configured.",
    );
    return null;
  }
  if (serviceAccountJson && serviceAccountPath) {
    console.error(
      "Configure only one of FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_SERVICE_ACCOUNT_PATH.",
    );
    return null;
  }

  try {
    const contents = serviceAccountJson ?? readFileSync(serviceAccountPath!, "utf8");
    const serviceAccount = parseFirebaseServiceAccount(contents);
    const app =
      getApps().find((candidate) => candidate.name === "[DEFAULT]") ??
      initializeApp({ credential: cert(serviceAccount) });
    console.info("Firebase Admin initialized for native push notifications.");
    return getMessaging(app);
  } catch (error) {
    console.error("Could not initialize Firebase Admin; native push notifications are unavailable:", error);
    return null;
  }
};

const firebaseMessaging = initializeFirebaseMessaging();

export const isPushStoreAvailable = () => mongoose.connection.readyState === 1;
export const isPushAvailable = () => vapidConfigured && isPushStoreAvailable();
export const isFcmAvailable = () => firebaseMessaging !== null && isPushStoreAvailable();

export const getPushPublicKey = () => (isPushAvailable() ? vapidPublicKey : undefined);

export const storePushSubscription = async (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  userId: string,
  role: PushRole,
) => {
  await PushSubscription.findOneAndUpdate(
    { endpoint: subscription.endpoint },
    {
      $set: {
        userId,
        role,
        keys: subscription.keys,
      },
    },
    { upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
};

export const removePushSubscription = async (endpoint: string, userId: string) => {
  await PushSubscription.deleteOne({ endpoint, userId });
};

export const storeFcmToken = async (
  fcmToken: string,
  userId: string,
  role: PushRole,
) => {
  await FcmToken.findOneAndUpdate(
    { fcmToken },
    { $set: { userId, role } },
    { upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
};

export const removeFcmToken = async (fcmToken: string, userId: string) => {
  await FcmToken.deleteOne({ fcmToken, userId });
};

export const sendOrderPushNotification = async (
  event: string,
  room: string,
  payload: Record<string, unknown>,
) => {
  let role: PushRole;
  let title: string;
  let body: string;

  if (event === "order:new") {
    role = "merchant";
    title = "New order received";
    body = "A customer placed an order. Open ProneX to review it.";
  } else if (event === "order:available") {
    role = "rider";
    title = "New delivery request";
    body = "A delivery request is available nearby.";
  } else {
    return;
  }

  if (!isPushStoreAvailable()) return;

  const orderId = typeof payload.orderId === "string" ? payload.orderId : undefined;
  if (!orderId) {
    console.error(`Skipped ${event} push because the order ID is missing.`);
    return;
  }

  const [subscriptions, fcmTokens] = await Promise.all([
    vapidConfigured ? PushSubscription.find({ userId: room, role }).lean() : [],
    firebaseMessaging ? FcmToken.find({ userId: room, role }).lean() : [],
  ]);
  const notification = JSON.stringify({
    title,
    body,
    tag: `order-${orderId}`,
    url: "/",
  });

  const sendWebPush = async () => {
    const results = await Promise.allSettled(
      subscriptions.map((subscription) =>
        sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: subscription.keys,
          },
          notification,
        ),
      ),
    );

    for (const [index, result] of results.entries()) {
      if (result.status === "fulfilled") continue;

      const subscription = subscriptions[index];
      if (!subscription) continue;

      const statusCode =
        typeof result.reason === "object" &&
        result.reason !== null &&
        "statusCode" in result.reason &&
        typeof result.reason.statusCode === "number"
          ? result.reason.statusCode
          : undefined;
      console.error(`Web Push delivery failed for ${event} to user ${room}:`, result.reason);

      if (statusCode === 404 || statusCode === 410) {
        await PushSubscription.deleteOne({ _id: subscription._id });
      }
    }
  };

  const sendFcm = async () => {
    if (!firebaseMessaging) return;

    const results = await Promise.allSettled(
      fcmTokens.map(({ fcmToken }) =>
        firebaseMessaging.send({
          token: fcmToken,
          notification: { title, body },
          data: { event, orderId, url: "/" },
          android: {
            priority: "high",
            notification: {
              channelId: "pronex_orders_channel",
              sound: "order_alert",
              tag: `order-${orderId}`,
            },
          },
        }),
      ),
    );

    for (const [index, result] of results.entries()) {
      if (result.status === "fulfilled") continue;

      const token = fcmTokens[index];
      if (!token) continue;

      const errorCode =
        typeof result.reason === "object" &&
        result.reason !== null &&
        "code" in result.reason &&
        typeof result.reason.code === "string"
          ? result.reason.code
          : undefined;
      console.error(`FCM delivery failed for ${event} to user ${room}:`, result.reason);

      if (
        errorCode === "messaging/registration-token-not-registered" ||
        errorCode === "messaging/invalid-registration-token"
      ) {
        await FcmToken.deleteOne({ _id: token._id });
      }
    }
  };

  await Promise.all([sendWebPush(), sendFcm()]);
};
