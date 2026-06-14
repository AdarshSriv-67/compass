/* Formatting helpers — cardinal names, coordinate formats, degrees. */

const CARDINALS_16 = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
];

/** 16-point cardinal name for a bearing in degrees. */
export function cardinal(deg: number): string {
  const i = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return CARDINALS_16[i];
}

/** "245°" with optional padded width. */
export function fmtDeg(deg: number, pad = 3): string {
  const v = Math.round((((deg % 360) + 360) % 360));
  return `${String(v).padStart(pad, '0')}°`;
}

/** Decimal degrees, e.g. "47.6205°". */
export function fmtDD(value: number, digits = 5): string {
  return `${value.toFixed(digits)}°`;
}

/** Degrees-minutes-seconds with hemisphere, e.g. 47°37'13.8"N. */
export function fmtDMS(value: number, isLat: boolean): string {
  const hemi = value >= 0 ? (isLat ? 'N' : 'E') : isLat ? 'S' : 'W';
  const abs = Math.abs(value);
  const d = Math.floor(abs);
  const mFloat = (abs - d) * 60;
  const m = Math.floor(mFloat);
  const s = (mFloat - m) * 60;
  return `${d}°${String(m).padStart(2, '0')}'${s.toFixed(1)}"${hemi}`;
}

/** Meters with sensible unit, e.g. "12.4 m" or "1.2 km". */
export function fmtMeters(m: number | null | undefined): string {
  if (m == null || !isFinite(m)) return '—';
  if (Math.abs(m) >= 1000) return `${(m / 1000).toFixed(2)} km`;
  return `${m.toFixed(m < 10 ? 1 : 0)} m`;
}

/** HH:MM in the viewer's local timezone. */
export function fmtClock(date: Date | null): string {
  if (!date) return '—';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Declination string, e.g. "13.2° E" / "3.9° W". */
export function fmtDeclination(d: number): string {
  const dir = d >= 0 ? 'E' : 'W';
  return `${Math.abs(d).toFixed(1)}° ${dir}`;
}
