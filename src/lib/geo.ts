/* Geolocation wrapper — promise + watch helpers. */

export interface Position {
  lat: number;
  lon: number;
  altitude: number | null; // meters above WGS-84 ellipsoid
  accuracy: number | null; // meters
  altitudeAccuracy: number | null;
  speed: number | null; // m/s
  heading: number | null; // GPS course over ground, degrees true
  timestamp: number;
}

function toPosition(p: GeolocationPosition): Position {
  const c = p.coords;
  return {
    lat: c.latitude,
    lon: c.longitude,
    altitude: c.altitude,
    accuracy: c.accuracy,
    altitudeAccuracy: c.altitudeAccuracy,
    speed: c.speed,
    heading: Number.isFinite(c.heading as number) ? (c.heading as number) : null,
    timestamp: p.timestamp,
  };
}

export function geoSupported(): boolean {
  return typeof navigator !== 'undefined' && 'geolocation' in navigator;
}

/** Continuously watch position. Returns a stop() function. */
export function watchPosition(
  onUpdate: (p: Position) => void,
  onError: (e: GeolocationPositionError) => void
): () => void {
  if (!geoSupported()) {
    onError({ code: 2, message: 'Geolocation not supported' } as GeolocationPositionError);
    return () => {};
  }
  const id = navigator.geolocation.watchPosition((p) => onUpdate(toPosition(p)), onError, {
    enableHighAccuracy: true,
    maximumAge: 1000,
    timeout: 20000,
  });
  return () => navigator.geolocation.clearWatch(id);
}
