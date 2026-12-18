import express, { type Request, type Response } from "express";
import jwt, { type JwtPayload } from "jsonwebtoken";
import {
  getPushPublicKey,
  isFcmAvailable,
  isPushAvailable,
  isPushStoreAvailable,
  removeFcmToken,
  removePushSubscription,
  storeFcmToken,
  storePushSubscription,
} from "../push.js";
import type { PushRole } from "../models/PushSubscription.js";

interface PushUser {
  id: string;
  role: PushRole;
}

const getFcmToken = (body: unknown): string | undefined => {
  if (typeof body !== "object" || body === null || !("fcmToken" in body)) {
    return undefined;
  }
  const fcmToken = body.fcmToken;
  return typeof fcmToken === "string" ? fcmToken : undefined;
};

const router = express.Router();

const getPushUser = (req: Request, res: Response): PushUser | null => {
  const authorization = req.header("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  const secret = process.env.JWT_SEC;

  if (!token || !secret) {
    res.status(token ? 503 : 401).json({ message: token ? "Push authentication is unavailable" : "Sign-in is required" });
    return null;
  }

  try {
    const decoded = jwt.verify(token, secret);
    if (!decoded || typeof decoded !== "object" || !("user" in decoded)) {
      res.status(401).json({ message: "Invalid sign-in token" });
      return null;
    }

    const user = (decoded as JwtPayload & { user?: Record<string, unknown> }).user;
    const id = typeof user?._id === "string"
      ? user._id
      : typeof user?.id === "string"
        ? user.id
        : undefined;
    const role = user?.role;

    if (!id || (role !== "merchant" && role !== "rider")) {
      res.status(403).json({ message: "Background order alerts are only available to merchants and riders" });
      return null;
    }

    return { id, role };
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
      res.status(401).json({ message: "Sign-in token is invalid or expired" });
      return null;
    }
    console.error("Failed to verify push subscription token:", error);
    res.status(500).json({ message: "Could not verify sign-in" });
    return null;
  }
};

router.get("/public-key", (_req, res) => {
  const publicKey = getPushPublicKey();
  if (!publicKey) {
    return res.status(503).json({ message: "Background order alerts are not configured yet" });
  }
  return res.json({ publicKey });
});

router.post("/subscriptions", async (req, res) => {
  if (!isPushAvailable()) {
    return res.status(503).json({ message: "Background order alerts are not available right now" });
  }

  const user = getPushUser(req, res);
  if (!user) return;

  const subscription = req.body as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  };
  const endpoint = subscription.endpoint;
  const p256dh = subscription.keys?.p256dh;
  const auth = subscription.keys?.auth;

  if (
    typeof endpoint !== "string" ||
    endpoint.length > 2048 ||
    !endpoint.startsWith("https://") ||
    typeof p256dh !== "string" ||
    p256dh.length > 512 ||
    typeof auth !== "string" ||
    auth.length > 512
  ) {
    return res.status(400).json({ message: "A valid browser push subscription is required" });
  }

  try {
    await storePushSubscription({ endpoint, keys: { p256dh, auth } }, user.id, user.role);
    return res.status(204).end();
  } catch (error) {
    console.error("Failed to save push subscription:", error);
    return res.status(500).json({ message: "Could not save background alert settings" });
  }
});

router.delete("/subscriptions", async (req, res) => {
  if (!isPushAvailable()) {
    return res.status(503).json({ message: "Background order alerts are not available right now" });
  }

  const user = getPushUser(req, res);
  if (!user) return;

  const endpoint = (req.body as { endpoint?: unknown }).endpoint;
  if (typeof endpoint !== "string" || endpoint.length > 2048 || !endpoint.startsWith("https://")) {
    return res.status(400).json({ message: "A valid browser push endpoint is required" });
  }

  try {
    await removePushSubscription(endpoint, user.id);
    return res.status(204).end();
  } catch (error) {
    console.error("Failed to remove push subscription:", error);
    return res.status(500).json({ message: "Could not update background alert settings" });
  }
});

router.post("/fcm-tokens", async (req, res) => {
  if (!isPushStoreAvailable()) {
    return res.status(503).json({ message: "Push notification storage is not available right now" });
  }
  if (!isFcmAvailable()) {
    return res.status(503).json({ message: "Native push notifications are not configured on the server" });
  }

  const user = getPushUser(req, res);
  if (!user) return;

  const fcmToken = getFcmToken(req.body);
  if (
    typeof fcmToken !== "string" ||
    fcmToken.trim() !== fcmToken ||
    fcmToken.trim().length < 20 ||
    fcmToken.length > 4096
  ) {
    return res.status(400).json({ message: "A valid FCM registration token is required" });
  }

  try {
    await storeFcmToken(fcmToken, user.id, user.role);
    return res.status(204).end();
  } catch (error) {
    console.error("Failed to save FCM registration token:", error);
    return res.status(500).json({ message: "Could not register native push notifications" });
  }
});

router.delete("/fcm-tokens", async (req, res) => {
  if (!isPushStoreAvailable()) {
    return res.status(503).json({ message: "Push notification storage is not available right now" });
  }

  const user = getPushUser(req, res);
  if (!user) return;

  const fcmToken = getFcmToken(req.body);
  if (
    typeof fcmToken !== "string" ||
    fcmToken.trim() !== fcmToken ||
    fcmToken.trim().length < 20 ||
    fcmToken.length > 4096
  ) {
    return res.status(400).json({ message: "A valid FCM registration token is required" });
  }

  try {
    await removeFcmToken(fcmToken, user.id);
    return res.status(204).end();
  } catch (error) {
    console.error("Failed to remove FCM registration token:", error);
    return res.status(500).json({ message: "Could not unregister native push notifications" });
  }
});

export default router;
