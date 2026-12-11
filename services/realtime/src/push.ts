import { sendNotification, setVapidDetails } from "web-push";
import mongoose from "mongoose";
import dotenv from "dotenv";
import PushSubscription, { type PushRole } from "./models/PushSubscription.js";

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

export const isPushAvailable = () => vapidConfigured && mongoose.connection.readyState === 1;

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

  if (!isPushAvailable()) return;

  const orderId = typeof payload.orderId === "string" ? payload.orderId : undefined;
  if (!orderId) {
    console.error(`Skipped ${event} push because the order ID is missing.`);
    return;
  }

  const subscriptions = await PushSubscription.find({ userId: room, role }).lean();
  const notification = JSON.stringify({
    title,
    body,
    tag: `order-${orderId}`,
    url: "/",
  });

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
