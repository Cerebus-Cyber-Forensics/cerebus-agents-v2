export interface CapturedLocation {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  capturedAt: string;
}

export type LocationPermissionState =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'unsupported';

function roundCoord(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function hasValidCoordinates(
  lat?: number | null,
  lng?: number | null,
): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function formatCoordinates(
  lat?: number | null,
  lng?: number | null,
): string {
  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !hasValidCoordinates(lat, lng)
  ) {
    return '';
  }
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

export function formatLocationTimestamp(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString('en-ZA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function buildExternalMapUrl(
  lat?: number | null,
  lng?: number | null,
): string {
  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !hasValidCoordinates(lat, lng)
  ) {
    return '#';
  }
  return `https://maps.google.com/?q=${encodeURIComponent(`${lat},${lng}`)}`;
}

export async function getLocationPermissionState(): Promise<LocationPermissionState> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return 'unsupported';
  }
  if (!('permissions' in navigator) || !navigator.permissions?.query) {
    return 'prompt';
  }
  try {
    const status = await navigator.permissions.query({
      name: 'geolocation' as PermissionName,
    });
    if (
      status.state === 'granted' ||
      status.state === 'denied' ||
      status.state === 'prompt'
    ) {
      return status.state;
    }
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

function requestPosition(
  options: PositionOptions,
): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function mapGeolocationError(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = Number((err as { code: unknown }).code);
    if (code === 1) {
      return 'Location access was denied. Allow location permission in your browser settings and try again.';
    }
    if (code === 2) {
      return 'Your current device position is unavailable. Check GPS or network connectivity and try again.';
    }
    if (code === 3) {
      return 'Location request timed out. Please try capturing again.';
    }
  }
  return 'Unable to capture your current location.';
}

export async function captureCurrentLocation(): Promise<CapturedLocation> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    throw new Error('Geolocation is not supported by this browser.');
  }

  let position: GeolocationPosition;
  try {
    position = await requestPosition({
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 30000,
    });
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? Number((err as { code: unknown }).code)
        : 0;
    if (code === 1) {
      throw new Error(mapGeolocationError(err));
    }
    try {
      position = await requestPosition({
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 60000,
      });
    } catch (fallbackErr) {
      throw new Error(mapGeolocationError(fallbackErr));
    }
  }

  const latitude = roundCoord(position.coords.latitude);
  const longitude = roundCoord(position.coords.longitude);
  const rawAcc = position.coords.accuracy;
  const accuracyMeters =
    typeof rawAcc === 'number' && Number.isFinite(rawAcc) && rawAcc >= 0
      ? Math.round(rawAcc)
      : undefined;

  return {
    latitude,
    longitude,
    accuracyMeters,
    capturedAt: new Date().toISOString().slice(0, 19) + 'Z',
  };
}

export function extractAgentLocation(
  record?: {
    location?: {
      latitude?: number;
      longitude?: number;
      accuracyMeters?: number;
      capturedAt?: string;
    } | null;
    locationLat?: number;
    locationLng?: number;
    locationAccuracy?: number;
    locationCapturedAt?: string;
  } | null,
): CapturedLocation | null {
  if (!record) return null;
  if (
    record.location &&
    typeof record.location.latitude === 'number' &&
    typeof record.location.longitude === 'number' &&
    hasValidCoordinates(record.location.latitude, record.location.longitude)
  ) {
    return {
      latitude: record.location.latitude,
      longitude: record.location.longitude,
      accuracyMeters: record.location.accuracyMeters,
      capturedAt: record.location.capturedAt || record.locationCapturedAt || '',
    };
  }
  if (
    typeof record.locationLat === 'number' &&
    typeof record.locationLng === 'number' &&
    hasValidCoordinates(record.locationLat, record.locationLng)
  ) {
    return {
      latitude: record.locationLat,
      longitude: record.locationLng,
      accuracyMeters: record.locationAccuracy,
      capturedAt: record.locationCapturedAt || '',
    };
  }
  return null;
}

export async function tryAutoCaptureCurrentLocation(
  timeoutMs = 4500,
): Promise<CapturedLocation | null> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return null;
  }
  try {
    const perm = await getLocationPermissionState();
    if (perm === 'denied' || perm === 'unsupported') {
      return null;
    }
    const position = await requestPosition({
      enableHighAccuracy: true,
      timeout: timeoutMs,
      maximumAge: 60000,
    });
    const latitude = roundCoord(position.coords.latitude);
    const longitude = roundCoord(position.coords.longitude);
    const rawAcc = position.coords.accuracy;
    const accuracyMeters =
      typeof rawAcc === 'number' && Number.isFinite(rawAcc) && rawAcc >= 0
        ? Math.round(rawAcc)
        : undefined;
    return {
      latitude,
      longitude,
      accuracyMeters,
      capturedAt: new Date().toISOString().slice(0, 19) + 'Z',
    };
  } catch {
    return null;
  }
}
