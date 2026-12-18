import { Capacitor } from "@capacitor/core";
import {
  Geolocation,
  type Position as CapacitorPosition,
  type PositionOptions as CapacitorPositionOptions,
} from "@capacitor/geolocation";

export interface LocationPosition {
  coords: {
    latitude: number;
    longitude: number;
  };
}

export class LocationPermissionError extends Error {
  constructor() {
    super("Allow location access in Android settings, then try again.");
    this.name = "LocationPermissionError";
  }
}

const hasLocationPermission = (status: { location: string; coarseLocation: string }) =>
  status.location === "granted" || status.coarseLocation === "granted";

let pendingPermissionRequest: Promise<void> | null = null;

const ensureNativeLocationPermission = async () => {
  if (pendingPermissionRequest) {
    await pendingPermissionRequest;
    return;
  }

  const request = async () => {
    const current = await Geolocation.checkPermissions();
    if (hasLocationPermission(current)) return;

    const requested = await Geolocation.requestPermissions({ permissions: ["location"] });
    if (!hasLocationPermission(requested)) throw new LocationPermissionError();
  };

  pendingPermissionRequest = request();
  try {
    await pendingPermissionRequest;
  } finally {
    pendingPermissionRequest = null;
  }
};

const normalizePosition = (position: Pick<CapacitorPosition, "coords"> | GeolocationPosition): LocationPosition => ({
  coords: {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
  },
});

export const getCurrentLocation = async (
  options?: CapacitorPositionOptions,
): Promise<LocationPosition> => {
  if (Capacitor.isNativePlatform()) {
    await ensureNativeLocationPermission();
    return normalizePosition(await Geolocation.getCurrentPosition(options));
  }

  if (!navigator.geolocation) throw new Error("Geolocation is not supported by this browser.");
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(normalizePosition(position)),
      reject,
      options,
    );
  });
};

export const watchCurrentLocation = async (
  onPosition: (position: LocationPosition) => void,
  onError: (error: unknown) => void,
  options?: CapacitorPositionOptions,
): Promise<() => void> => {
  if (Capacitor.isNativePlatform()) {
    await ensureNativeLocationPermission();
    const id = await Geolocation.watchPosition(options ?? {}, (position, error) => {
      if (error) {
        onError(error);
      } else if (position) {
        onPosition(normalizePosition(position));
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
    (position) => onPosition(normalizePosition(position)),
    onError,
    options,
  );
  return () => navigator.geolocation.clearWatch(id);
};
