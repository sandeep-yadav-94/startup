import { useEffect, useState } from "react";
import axios from "axios";
import { Capacitor } from "@capacitor/core";
import { realtimeService } from "../main";

type PushRole = "merchant" | "rider";

const PUSH_ENABLED_KEY = "orderPushNotificationsEnabled";

const decodeVapidKey = (key: string) => {
  const padded = key + "=".repeat((4 - (key.length % 4)) % 4);
  const decoded = window.atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index += 1) {
    bytes[index] = decoded.charCodeAt(index);
  }
  return bytes;
};

const getAuthHeaders = () => {
  const token = localStorage.getItem("token");
  if (!token?.trim()) throw new Error("Please sign in again to enable background alerts.");
  return { Authorization: `Bearer ${token}` };
};

const PushNotificationToggle = ({ role }: { role: PushRole }) => {
  const isNative = Capacitor.isNativePlatform();
  const supported = !isNative && typeof window !== "undefined"
    && "serviceWorker" in navigator
    && "PushManager" in window
    && "Notification" in window;
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!supported) return;

    let active = true;
    const syncExistingSubscription = async () => {
      try {
        if (Notification.permission !== "granted") return;
        const registration = await navigator.serviceWorker.register("/push-sw.js");
        const subscription = await registration.pushManager.getSubscription();
        if (!subscription) return;
        await axios.post(
          `${realtimeService}/api/v1/push/subscriptions`,
          subscription.toJSON(),
          { headers: getAuthHeaders() },
        );
        if (active) {
          setEnabled(true);
          localStorage.setItem(PUSH_ENABLED_KEY, "true");
        }
      } catch (syncError) {
        console.error("Failed to sync existing push subscription:", syncError);
        if (active) setError("Could not sync background alerts. Try enabling them again.");
      }
    };

    void syncExistingSubscription();
    return () => {
      active = false;
    };
  }, [role, supported]);

  const enable = async () => {
    setBusy(true);
    setError("");
    try {
      const publicKeyRequest = axios.get<{ publicKey: string }>(
        `${realtimeService}/api/v1/push/public-key`,
      );
      const permissionRequest = Notification.requestPermission();
      const [{ data }, permission] = await Promise.all([publicKeyRequest, permissionRequest]);

      if (permission !== "granted") {
        throw new Error(permission === "denied"
          ? "Notifications are blocked in your browser settings."
          : "Allow notifications to receive new order alerts.");
      }

      const registration = await navigator.serviceWorker.register("/push-sw.js");
      const subscription = await registration.pushManager.getSubscription()
        ?? await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeVapidKey(data.publicKey),
        });

      await axios.post(
        `${realtimeService}/api/v1/push/subscriptions`,
        subscription.toJSON(),
        { headers: getAuthHeaders() },
      );
      setEnabled(true);
      localStorage.setItem(PUSH_ENABLED_KEY, "true");
    } catch (enableError) {
      console.error("Failed to enable background order alerts:", enableError);
      const responseMessage = axios.isAxiosError<{ message?: string }>(enableError)
        ? enableError.response?.data?.message
        : undefined;
      setError(
        responseMessage ||
          (enableError instanceof Error ? enableError.message : "Could not enable background alerts."),
      );
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    setError("");
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await axios.delete(`${realtimeService}/api/v1/push/subscriptions`, {
          data: subscription.toJSON(),
          headers: getAuthHeaders(),
        });
        await subscription.unsubscribe();
      }
      setEnabled(false);
      localStorage.removeItem(PUSH_ENABLED_KEY);
    } catch (disableError) {
      console.error("Failed to disable background order alerts:", disableError);
      const responseMessage = axios.isAxiosError<{ message?: string }>(disableError)
        ? disableError.response?.data?.message
        : undefined;
      setError(responseMessage || "Could not turn off background alerts. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!supported) {
    return (
      <p className="text-xs text-[#818a83]">
        {isNative
          ? "Native order alerts are managed in Android notification settings."
          : "Background notifications are not supported in this browser."}
      </p>
    );
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={() => void (enabled ? disable() : enable())}
        disabled={busy}
        className="inline-flex min-h-10 items-center justify-center rounded-md border border-[#e5e9e5] px-3 text-xs font-semibold text-[#566159] transition hover:bg-[#f7f8f6] disabled:cursor-wait disabled:opacity-60"
      >
        {busy ? "Updating alerts..." : enabled ? "Turn off background alerts" : "Enable background alerts"}
      </button>
      {error && <p role="alert" className="max-w-64 text-xs text-[#9b493c]">{error}</p>}
    </div>
  );
};

export default PushNotificationToggle;
