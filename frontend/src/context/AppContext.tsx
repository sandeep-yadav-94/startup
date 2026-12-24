import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import toast from "react-hot-toast";
import { authService, businessService, realtimeService } from "../config";
import axios from "axios";
import type { AppContextType, ICart, Location, User } from "../types";
import { getCurrentLocation, getLocationErrorMessage } from "../utils/geolocation";

const AppContext = createContext<AppContextType | undefined>(undefined);
const FCM_TOKEN_KEY = "pronexFcmToken";
const ORDER_CHANNEL_ID = "pronex_orders_channel";
const PENDING_RIDER_ORDER_KEY = "pronexPendingRiderOrderId";
let pendingFcmTokenRegistration: Promise<void> | null = null;

interface AppProviderProps {
  children: ReactNode;
}

const requestLocation = (
  setLocation: AppContextType["setLocation"],
  setCity: AppContextType["setCity"],
  setLoadingLocation: AppContextType["setLoadingLocation"],
  setLocationError: React.Dispatch<React.SetStateAction<string | null>>,
  showErrorToast: boolean,
): Promise<Location | null> => {
  setLoadingLocation(true);
  setLocationError(null);
  return getCurrentLocation({
    enableHighAccuracy: true,
    timeout: 15000,
    maximumAge: 10000,
  }).then(async (position) => {
    const { latitude, longitude } = position.coords;
    const nextLocation: Location = {
      latitude,
      longitude,
      accuracy: position.coords.accuracy,
      precision: position.precision,
      formattedAddress: "Current location",
    };
    setLocation(nextLocation);
    try {
      const { data } = await axios.get<{
        display_name?: string;
        address?: {
          city?: string;
          municipality?: string;
          town?: string;
          state_district?: string;
          county?: string;
        };
      }>(`${businessService}/api/address/reverse`, {
        params: { lat: latitude, lng: longitude },
        timeout: 10000,
      });

      const resolvedLocation = {
        ...nextLocation,
        formattedAddress: data.display_name || "Current location",
      };

      const address = data.address ?? {};
      setCity(
        address.city ||
        address.municipality ||
        address.town ||
        address.state_district ||
        address.county ||
        "Your Location",
      );
      setLocation(resolvedLocation);
      return resolvedLocation;
    } catch (error) {
      console.error("Location reverse geocoding error:", error);
      const fallbackLocation = { ...nextLocation, formattedAddress: "Current location" };
      setLocation(fallbackLocation);
      setCity("Your Location");
      return fallbackLocation;
    }
  }).catch((error: unknown) => {
    console.error("Could not get current location:", error);
    const message = getLocationErrorMessage(error);
    setLocationError(message);
    if (showErrorToast) toast.error(message);
    setCity(message.includes("permission") ? "Location permission needed" : "Location unavailable");
    return null;
  }).finally(() => {
    setLoadingLocation(false);
  });
};

export const AppProvider = ({ children }: AppProviderProps) => {
  const [user, setUser] = useState<User | null>(null);
  const [isAuth, setIsAuth] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pendingRiderOrderId, setPendingRiderOrderId] = useState<string | null>(() =>
    localStorage.getItem(PENDING_RIDER_ORDER_KEY),
  );

  const [location, setLocation] = useState<Location | null>(null);
  const [loadingLocation, setLoadingLocation] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [city, setCity] = useState("fetching location...");

  const [cart, setCart] = useState<ICart[]>([]);
  const [subTotal, setSubTotal] = useState(0);
  const [quantity, setQuantity] = useState(0);
  const userId = user?._id;
  const userRole = user?.role;

  const clearPendingRiderOrder = useCallback(() => {
    localStorage.removeItem(PENDING_RIDER_ORDER_KEY);
    setPendingRiderOrderId(null);
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let active = true;
    let listenerHandle: { remove: () => Promise<void> } | null = null;
    void PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
      const data: unknown = notification.data;
      if (
        typeof data !== "object" ||
        data === null ||
        !("event" in data) ||
        data.event !== "order:available" ||
        !("orderId" in data) ||
        typeof data.orderId !== "string" ||
        !/^[0-9a-fA-F]{24}$/.test(data.orderId)
      ) {
        return;
      }

      localStorage.setItem(PENDING_RIDER_ORDER_KEY, data.orderId);
      setPendingRiderOrderId(data.orderId);
    }).then((handle) => {
      if (!active) {
        void handle.remove();
        return;
      }
      listenerHandle = handle;
    }).catch((error: unknown) => {
      console.error("Could not listen for native notification taps:", error);
    });

    return () => {
      active = false;
      if (listenerHandle) {
        void listenerHandle.remove().catch((error: unknown) => {
          console.error("Could not remove the native notification tap listener:", error);
        });
      }
    };
  }, []);

  const logout = useCallback(async () => {
    let pushCleanupError: unknown;

    if (Capacitor.isNativePlatform()) {
      try {
        await pendingFcmTokenRegistration;
        const fcmToken = localStorage.getItem(FCM_TOKEN_KEY);
        const authToken = localStorage.getItem("token");
        if (fcmToken && authToken) {
          await axios.delete(`${realtimeService}/api/v1/push/fcm-tokens`, {
            data: { fcmToken },
            headers: { Authorization: `Bearer ${authToken}` },
          });
        }
      } catch (error) {
        pushCleanupError = error;
        console.error("Could not remove the native push registration during logout:", error);
      }

      try {
        await PushNotifications.unregister();
      } catch (error) {
        pushCleanupError ??= error;
        console.error("Could not unregister native push notifications:", error);
      } finally {
        localStorage.removeItem(FCM_TOKEN_KEY);
      }
    }

    localStorage.removeItem("token");
    localStorage.removeItem(PENDING_RIDER_ORDER_KEY);
    setPendingRiderOrderId(null);
    setUser(null);
    setIsAuth(false);

    if (pushCleanupError) {
      throw new Error("You were logged out, but push cleanup did not complete. Please check your connection.");
    }
  }, []);

  useEffect(() => {
    if (
      !Capacitor.isNativePlatform() ||
      !userId ||
      (userRole !== "merchant" && userRole !== "rider")
    ) {
      return;
    }

    let active = true;
    const listenerHandles: Array<{ remove: () => Promise<void> }> = [];
    const setupNativePush = async () => {
      const currentPermission = await PushNotifications.checkPermissions();
      const permission = currentPermission.receive === "granted"
        ? currentPermission
        : await PushNotifications.requestPermissions();

      if (!active) return;
      if (permission.receive !== "granted") {
        throw new Error("Allow notifications in Android settings to receive order alerts.");
      }

      if (Capacitor.getPlatform() === "android") {
        await PushNotifications.createChannel({
          id: ORDER_CHANNEL_ID,
          name: "ProneX order alerts",
          description: "New orders and delivery requests",
          importance: 5,
          sound: "order_alert.mp3",
        });
      }
      if (!active) return;

      const registrationListener = await PushNotifications.addListener("registration", ({ value }) => {
        if (!active || !value) return;

        localStorage.setItem(FCM_TOKEN_KEY, value);
        const authToken = localStorage.getItem("token");
        if (!authToken) return;

        pendingFcmTokenRegistration = axios.post(
          `${realtimeService}/api/v1/push/fcm-tokens`,
          { fcmToken: value },
          { headers: { Authorization: `Bearer ${authToken}` } },
        ).then(() => undefined).catch((error: unknown) => {
          console.error("Could not register the FCM token with realtime:", error);
          if (active) toast.error("Native order alerts could not be connected. Please try again.");
        });
      });
      if (!active) {
        await registrationListener.remove();
        return;
      }
      listenerHandles.push(registrationListener);

      const registrationErrorListener = await PushNotifications.addListener("registrationError", (error) => {
        console.error("Native push registration failed:", error);
        if (active) toast.error("Could not enable native notifications. Check Firebase and Android notification settings.");
      });
      if (!active) {
        await registrationErrorListener.remove();
        return;
      }
      listenerHandles.push(registrationErrorListener);

      if (active) await PushNotifications.register();
    };

    void setupNativePush().catch((error: unknown) => {
      console.error("Could not set up native order notifications:", error);
      if (active) {
        toast.error(error instanceof Error ? error.message : "Could not set up native order notifications.");
      }
    });

    return () => {
      active = false;
      void Promise.all(listenerHandles.map((handle) => handle.remove())).catch((error: unknown) => {
        console.error("Could not remove native push listeners:", error);
      });
    };
  }, [userId, userRole]);

  const fetchUser = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token) {
      setLoading(false);
      return;
    }

    try {
      const { data } = await axios.get(`${authService}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setUser(data);
      setIsAuth(true);
    } catch (error) {
      console.error("Error fetching user:", error);
      setUser(null);
      setIsAuth(false);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchCart = useCallback(async () => {
    if (!user || user.role !== "customer") {
      setCart([]);
      setSubTotal(0);
      setQuantity(0);
      return;
    }

    try {
      const { data } = await axios.get<{
        cart?: ICart[];
        subtotal?: number;
        cartLength?: number;
      }>(`${businessService}/api/cart/all`, {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
      });
      setCart(data.cart || []);
      setSubTotal(data.subtotal || 0);
      setQuantity(data.cartLength || 0);
    } catch (error) {
      console.error("Error fetching cart:", error);
    }
  }, [user]);

  const refreshLocation = useCallback(
    (showErrorToast = false) =>
      requestLocation(setLocation, setCity, setLoadingLocation, setLocationError, showErrorToast),
    [],
  );

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void fetchUser();
    });
    return () => {
      active = false;
    };
  }, [fetchUser]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active && user?.role === "customer") void fetchCart();
    });
    return () => {
      active = false;
    };
  }, [user, fetchCart]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void refreshLocation();
    });
    return () => {
      active = false;
    };
  }, [refreshLocation]);

  return (
    <AppContext.Provider value={{
      user,
      pendingRiderOrderId,
      clearPendingRiderOrder,
      isAuth,
      loading,
      setUser,
      setIsAuth,
      setLoading,
      logout,
      location,
      setLocation,
      loadingLocation,
      setLoadingLocation,
      locationError,
      city,
      setCity,
      refreshLocation,
      cart,
      fetchCart,
      quantity,
      subTotal,
    }}>
      {children}
    </AppContext.Provider>
  );
};

export const useAppData = (): AppContextType => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useAppData must be used within an AppProvider");
  }
  return context;
};
