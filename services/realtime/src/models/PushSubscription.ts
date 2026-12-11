import mongoose, { Schema } from "mongoose";

export type PushRole = "merchant" | "rider";

export interface IStoredPushSubscription {
  endpoint: string;
  userId: string;
  role: PushRole;
  keys: {
    p256dh: string;
    auth: string;
  };
}

const pushSubscriptionSchema = new Schema<IStoredPushSubscription>(
  {
    endpoint: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    role: { type: String, required: true, enum: ["merchant", "rider"] },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
  },
  { timestamps: true },
);

const PushSubscription = mongoose.model<IStoredPushSubscription>(
  "PushSubscription",
  pushSubscriptionSchema,
  "push_subscriptions",
);

export default PushSubscription;
