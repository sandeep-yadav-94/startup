import { Capacitor } from "@capacitor/core";
import {
  Geolocation,
  type Position as CapacitorPosition,
  type PositionOptions as CapacitorPositionOptions,
} from "@capacitor/geolocation";

export interface LocationPosition {
  precision: "precise" | "approximate" | "unknown";
  coords: {
    latitude: number;
    longitude: number;
    accuracy: number;
  };
}

export class LocationPermissionError extends Error {
  constructor() {
    super("Allow location access in Android settings, then try again.");
    this.name = "LocationPermissionError";
  }
}

const hasCoarseLocationPermission = (status: { location: string; coarseLocation: string }) =>
  status.location === "granted" || status.coarseLocation === "granted";

let pendingPermissionRequest: Promise<void> | null = null;

const ensureNativeLocationPermission = async (): Promise<"precise" | "approximate"> => {
  if (pendingPermissionRequest) {
    await pendingPermissionRequest;
    const current = await Geolocation.checkPermissions();
    if (current.location === "granted") return "precise";
    if (hasCoarseLocationPermission(current)) return "approximate";
    throw new LocationPermissionError();
  }

  const request = async (): Promise<"precise" | "approximate"> => {
    const current = await Geolocation.checkPermissions();
    if (current.location === "granted") return "precise";
    if (hasCoarseLocationPermission(current)) return "approximate";

    const requested = await Geolocation.requestPermissions({ permissions: ["location"] });
    if (requested.location === "granted") return "precise";
    if (hasCoarseLocationPermission(requested)) return "approximate";
    throw new LocationPermissionError();
  };

  const requestPromise = request();
  pendingPermissionRequest = requestPromise.then(() => undefined);
  try {
    return await requestPromise;
  } finally {
    pendingPermissionRequest = null;
  }
};

const normalizePosition = (
  position: Pick<CapacitorPosition, "coords"> | GeolocationPosition,
  precision: LocationPosition["precision"],
): LocationPosition => ({
  precision,
  coords: {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy: position.coords.accuracy,
  },
});

const getErrorCode = (error: unknown): string | number | undefined =>
  typeof error === "object" && error !== null && "code" in error
    ? error.code as string | number
    : undefined;

const canRetryWithBalancedAccuracy = (error: unknown) => {
  if (error instanceof LocationPermissionError) return false;
  const code = getErrorCode(error);
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return code !== 1 &&
    code !== "OS-PLUG-GLOC-0003" &&
    code !== "OS-PLUG-GLOC-0007" &&
    !message.includes("permission") &&
    !message.includes("location services are not enabled");
};

export const getLocationErrorMessage = (error: unknown): string => {
  if (error instanceof LocationPermissionError) {
    return "Location permission is off. Allow approximate or precise location in Android settings, then try again.";
  }

  const code = getErrorCode(error);
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (code === 1 || code === "OS-PLUG-GLOC-0003" || message.includes("permission")) {
    return "Location permission was denied. Allow location access in app settings, then try again.";
  }
  if (code === "OS-PLUG-GLOC-0007" || message.includes("location services are not enabled")) {
    return "Device Location is turned off. Turn it on and try again.";
  }
  if (code === 3 || code === "OS-PLUG-GLOC-0010" || message.includes("in time") || message.includes("timeout")) {
    return "Could not get a location fix in time. Turn on Location and try again outdoors.";
  }
  if (code === "OS-PLUG-GLOC-0014" || code === "OS-PLUG-GLOC-0015" || message.includes("google play services")) {
    return "Google Play location services are unavailable. Update or enable Google Play services and try again.";
  }
  return "Could not get your location. Check that device Location is on and try again.";
};

const highAccuracyOptions = (options?: CapacitorPositionOptions): CapacitorPositionOptions => ({
  ...options,
  enableHighAccuracy: true,
  timeout: 15000,
  maximumAge: 10000,
});

const balancedOptions = (options?: CapacitorPositionOptions): CapacitorPositionOptions => ({
  ...options,
  enableHighAccuracy: false,
  timeout: 15000,
  maximumAge: 60000,
});

export const getCurrentLocation = async (
  options?: CapacitorPositionOptions,
): Promise<LocationPosition> => {
  if (Capacitor.isNativePlatform()) {
    const permissionPrecision = await ensureNativeLocationPermission();
    if (permissionPrecision === "approximate") {
      const position = await Geolocation.getCurrentPosition(balancedOptions(options));
      return normalizePosition(position, "approximate");
    }

    try {
      const position = await Geolocation.getCurrentPosition(highAccuracyOptions(options));
      return normalizePosition(position, "precise");
    } catch (error) {
      if (!canRetryWithBalancedAccuracy(error)) throw error;
      const position = await Geolocation.getCurrentPosition(balancedOptions(options));
      return normalizePosition(position, "approximate");
    }
  }

  if (!navigator.geolocation) throw new Error("Geolocation is not supported by this browser.");
  const getPosition = (requestOptions: PositionOptions) => new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, requestOptions);
  });
  try {
    return normalizePosition(await getPosition(highAccuracyOptions(options)), "precise");
  } catch (error) {
    if (!canRetryWithBalancedAccuracy(error)) throw error;
    return normalizePosition(await getPosition(balancedOptions(options)), "approximate");
  }
};

export const watchCurrentLocation = async (
  onPosition: (position: LocationPosition) => void,
  onError: (error: unknown) => void,
  options?: CapacitorPositionOptions,
): Promise<() => void> => {
  if (Capacitor.isNativePlatform()) {
    const permissionPrecision = await ensureNativeLocationPermission();
    const watchOptions = permissionPrecision === "approximate"
      ? { ...options, enableHighAccuracy: false }
      : options ?? {};
    const id = await Geolocation.watchPosition(watchOptions, (position, error) => {
      if (error) {
        onError(error);
      } else if (position) {
        onPosition(normalizePosition(position, permissionPrecision));
      }
    });
    return () => {
      void Geolocation.clearWatch({ id }).catch((error: unknown) => {
        console.error("Could not stop native location tracking:", error);
      });
    };
  }

  if (!navigator.geolocation) throw new Error("Geolocation is not supported by this browser.");
  const id = navigator.geolocation.watchPosition(
    (position) => onPosition(normalizePosition(position, "unknown")),
    onError,
    options,
  );
  return () => navigator.geolocation.clearWatch(id);
};
