/*
 * Bearing math — Qibla direction, sun azimuths (sunrise/sunset/solar noon),
 * great-circle bearings, and small angle helpers. All client-side.
 */

const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;

/** Normalize any angle to [0, 360). */
export function norm360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Smallest signed difference a→b in (−180, 180]. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

/** Initial great-circle bearing from point 1 to point 2 (degrees from true north). */
export function greatCircleBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const φ1 = lat1 * RAD;
  const φ2 = lat2 * RAD;
  const Δλ = (lon2 - lon1) * RAD;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return norm360(Math.atan2(y, x) * DEG);
}

/** Great-circle distance in km (mean Earth radius). */
export function greatCircleDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const φ1 = lat1 * RAD;
  const φ2 = lat2 * RAD;
  const Δφ = (lat2 - lat1) * RAD;
  const Δλ = (lon2 - lon1) * RAD;
  const a = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  return 6371.0088 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// The Kaaba, Mecca.
export const KAABA_LAT = 21.4224779;
export const KAABA_LON = 39.6457651;

/** True-north bearing to the Kaaba (Qibla) from a position. */
export function qiblaBearing(lat: number, lon: number): number {
  return greatCircleBearing(lat, lon, KAABA_LAT, KAABA_LON);
}

export interface SunBearings {
  /** Current solar azimuth (deg from true north), or null when below relevance. */
  azimuth: number;
  /** Solar elevation, degrees (negative = below horizon). */
  elevation: number;
  /** Azimuth of sunrise point, degrees true. */
  sunriseAzimuth: number | null;
  /** Azimuth of sunset point, degrees true. */
  sunsetAzimuth: number | null;
  /** UTC Date of sunrise / sunset for the local day, or null (polar day/night). */
  sunrise: Date | null;
  sunset: Date | null;
}

// ── Solar position (NOAA Solar Calculator equations) ─────────────────────────

function julianDay(date: Date): number {
  return date.getTime() / 86400000 + 2440587.5;
}

function solarPosition(date: Date, lat: number, lon: number) {
  const jd = julianDay(date);
  const T = (jd - 2451545.0) / 36525.0; // Julian centuries from J2000

  const L0 = norm360(280.46646 + T * (36000.76983 + T * 0.0003032));
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const Mr = M * RAD;
  const C =
    Math.sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * Mr) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * Mr) * 0.000289;
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);

  const epsilon0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const epsilon = epsilon0 + 0.00256 * Math.cos(omega * RAD);

  const decl = Math.asin(Math.sin(epsilon * RAD) * Math.sin(lambda * RAD)); // rad

  // Equation of time (minutes)
  const y = Math.tan((epsilon / 2) * RAD) ** 2;
  const L0r = L0 * RAD;
  const eot =
    4 *
    DEG *
    (y * Math.sin(2 * L0r) -
      2 * 0.016708634 * Math.sin(Mr) +
      4 * 0.016708634 * y * Math.sin(Mr) * Math.cos(2 * L0r) -
      0.5 * y * y * Math.sin(4 * L0r) -
      1.25 * 0.016708634 * 0.016708634 * Math.sin(2 * Mr));

  // True solar time → hour angle
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const trueSolarTime = (minutes + eot + 4 * lon) % 1440;
  let ha = trueSolarTime / 4 - 180;
  if (ha < -180) ha += 360;
  const har = ha * RAD;

  const latR = lat * RAD;
  const zenith = Math.acos(
    Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(har)
  );
  const elevation = 90 - zenith * DEG;

  let azimuth: number;
  const denom = Math.cos(latR) * Math.sin(zenith);
  if (Math.abs(denom) > 1e-9) {
    let az =
      Math.acos((Math.sin(latR) * Math.cos(zenith) - Math.sin(decl)) / denom) * DEG;
    azimuth = ha > 0 ? norm360(az + 180) : norm360(540 - az);
  } else {
    azimuth = lat > 0 ? 180 : 0;
  }
  return { elevation, azimuth, decl };
}

/**
 * Compute the azimuth of sunrise / sunset for the local day plus the current
 * solar azimuth & elevation. `now` defaults to the present instant.
 */
export function sunBearings(lat: number, lon: number, now = new Date()): SunBearings {
  const cur = solarPosition(now, lat, lon);

  // Sunrise/sunset azimuth via the standard formula with -0.833° refraction.
  const h0 = -0.833 * RAD;
  const latR = lat * RAD;
  const decl = cur.decl;
  const cosH = (Math.sin(h0) - Math.sin(latR) * Math.sin(decl)) / (Math.cos(latR) * Math.cos(decl));

  let sunriseAzimuth: number | null = null;
  let sunsetAzimuth: number | null = null;
  if (cosH >= -1 && cosH <= 1) {
    // azimuth at the horizon: cos(A) = sin(decl)/cos(lat) at h=0 approx;
    // use full formula at elevation h0.
    const z = Math.acos(
      (Math.sin(decl) - Math.sin(latR) * Math.sin(h0)) / (Math.cos(latR) * Math.cos(h0))
    );
    const a = z * DEG;
    sunriseAzimuth = norm360(a); // east-ish
    sunsetAzimuth = norm360(360 - a); // west-ish
  }

  // Sunrise/sunset times (UTC) for the day, NOAA method.
  const { sunrise, sunset } = sunriseSunsetTimes(lat, lon, now);

  return {
    azimuth: cur.azimuth,
    elevation: cur.elevation,
    sunriseAzimuth,
    sunsetAzimuth,
    sunrise,
    sunset,
  };
}

function sunriseSunsetTimes(lat: number, lon: number, ref: Date): { sunrise: Date | null; sunset: Date | null } {
  // Compute at local solar noon of the UTC day for stability.
  const dayStart = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate());
  const noonGuess = new Date(dayStart + 12 * 3600000 - lon * 240000); // approx local noon UTC
  const pos = solarPosition(noonGuess, lat, lon);
  const decl = pos.decl;
  const latR = lat * RAD;
  const h0 = -0.833 * RAD;
  const cosH = (Math.sin(h0) - Math.sin(latR) * Math.sin(decl)) / (Math.cos(latR) * Math.cos(decl));
  if (cosH < -1 || cosH > 1) return { sunrise: null, sunset: null };
  const ha = Math.acos(cosH) * DEG; // degrees

  // Equation of time at noon
  const jd = julianDay(noonGuess);
  const T = (jd - 2451545.0) / 36525.0;
  const L0 = norm360(280.46646 + T * (36000.76983 + T * 0.0003032));
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const epsilon0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const omega = 125.04 - 1934.136 * T;
  const epsilon = epsilon0 + 0.00256 * Math.cos(omega * RAD);
  const yEot = Math.tan((epsilon / 2) * RAD) ** 2;
  const L0r = L0 * RAD;
  const Mr = M * RAD;
  const eot =
    4 * DEG *
    (yEot * Math.sin(2 * L0r) - 2 * 0.016708634 * Math.sin(Mr) +
      4 * 0.016708634 * yEot * Math.sin(Mr) * Math.cos(2 * L0r) -
      0.5 * yEot * yEot * Math.sin(4 * L0r) -
      1.25 * 0.016708634 * 0.016708634 * Math.sin(2 * Mr));

  const solarNoonMin = 720 - 4 * lon - eot; // minutes UTC
  const sunriseMin = solarNoonMin - ha * 4;
  const sunsetMin = solarNoonMin + ha * 4;
  return {
    sunrise: new Date(dayStart + sunriseMin * 60000),
    sunset: new Date(dayStart + sunsetMin * 60000),
  };
}
