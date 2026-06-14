/*
 * Device orientation → magnetic compass heading.
 *
 * Handles:
 *  - iOS Safari (webkitCompassHeading + permission gesture)
 *  - Android/Chrome (deviceorientationabsolute, tilt-compensated)
 *  - screen-orientation compensation
 *  - circular low-pass filtering (smooths the rose without 359°→0° jumps)
 */

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export type Permission = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface CompassReading {
  /** Smoothed magnetic heading, degrees clockwise from magnetic north. */
  heading: number;
  /** Unsmoothed heading for this sample. */
  raw: number;
  /** Reported accuracy in degrees (iOS), or null. Lower is better. */
  accuracy: number | null;
  /** True when the sensor reports an absolute (north-referenced) frame. */
  absolute: boolean;
  /** Device tilt magnitude in degrees (how far from flat). */
  tilt: number;
}

function screenAngle(): number {
  const so = (screen as any).orientation;
  if (so && typeof so.angle === 'number') return so.angle;
  if (typeof (window as any).orientation === 'number') return (window as any).orientation;
  return 0;
}

/** Tilt-compensated compass heading from alpha/beta/gamma (absolute frame). */
function headingFromEuler(alpha: number, beta: number, gamma: number): number {
  const _x = beta * RAD;
  const _y = gamma * RAD;
  const _z = alpha * RAD;
  const cX = Math.cos(_x);
  const cY = Math.cos(_y);
  const cZ = Math.cos(_z);
  const sX = Math.sin(_x);
  const sY = Math.sin(_y);
  const sZ = Math.sin(_z);
  const Vx = -cZ * sY - sZ * sX * cY;
  const Vy = -sZ * sY + cZ * sX * cY;
  let h = Math.atan2(Vx, Vy) * DEG;
  if (h < 0) h += 360;
  return h;
}

export function orientationSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('ondeviceorientationabsolute' in window || 'ondeviceorientation' in window)
  );
}

export function needsPermissionGesture(): boolean {
  return (
    typeof DeviceOrientationEvent !== 'undefined' &&
    typeof (DeviceOrientationEvent as any).requestPermission === 'function'
  );
}

export async function requestPermission(): Promise<Permission> {
  if (!orientationSupported()) return 'unsupported';
  if (needsPermissionGesture()) {
    try {
      const res = await (DeviceOrientationEvent as any).requestPermission();
      return res === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }
  return 'granted';
}

export class Compass {
  private sx = 0; // smoothed sin
  private cx = 1; // smoothed cos
  private primed = false;
  private absoluteHandler?: (e: DeviceOrientationEvent) => void;
  private fallbackHandler?: (e: DeviceOrientationEvent) => void;
  private gotAbsolute = false;
  /** Smoothing factor 0..1 (higher = snappier, lower = smoother). */
  smoothing = 0.18;

  constructor(private onReading: (r: CompassReading) => void) {}

  start(): void {
    this.absoluteHandler = (e) => this.handle(e, true);
    this.fallbackHandler = (e) => {
      // Only use the relative event if no absolute stream has arrived.
      if (!this.gotAbsolute) this.handle(e, false);
    };
    window.addEventListener('deviceorientationabsolute', this.absoluteHandler as any, true);
    window.addEventListener('deviceorientation', this.fallbackHandler as any, true);
  }

  stop(): void {
    if (this.absoluteHandler)
      window.removeEventListener('deviceorientationabsolute', this.absoluteHandler as any, true);
    if (this.fallbackHandler)
      window.removeEventListener('deviceorientation', this.fallbackHandler as any, true);
  }

  /** Reset the filter (e.g. after calibration) so it snaps to the next reading. */
  reset(): void {
    this.primed = false;
  }

  private handle(e: DeviceOrientationEvent, isAbsoluteEvent: boolean): void {
    const webkit = (e as any).webkitCompassHeading as number | undefined;
    const beta = e.beta ?? 0;
    const gamma = e.gamma ?? 0;
    const tilt = Math.min(90, Math.hypot(beta, gamma));

    let raw: number | null = null;
    let accuracy: number | null = null;
    let absolute = false;

    if (typeof webkit === 'number' && webkit >= 0) {
      // iOS: already magnetic-north heading; compensate for screen rotation.
      raw = (webkit + screenAngle()) % 360;
      accuracy = (e as any).webkitCompassAccuracy ?? null;
      if (accuracy != null && accuracy < 0) accuracy = null;
      absolute = true;
    } else if ((isAbsoluteEvent || e.absolute) && e.alpha != null) {
      raw = (headingFromEuler(e.alpha, beta, gamma) + screenAngle()) % 360;
      absolute = true;
      this.gotAbsolute = true;
    } else if (e.alpha != null) {
      // Relative fallback — better than nothing; heading is not north-true.
      raw = (360 - e.alpha + screenAngle()) % 360;
      absolute = false;
    }

    if (raw == null) return;
    raw = ((raw % 360) + 360) % 360;

    const smoothed = this.smooth(raw);
    this.onReading({ heading: smoothed, raw, accuracy, absolute, tilt });
  }

  private smooth(deg: number): number {
    const r = deg * RAD;
    const s = Math.sin(r);
    const c = Math.cos(r);
    if (!this.primed) {
      this.sx = s;
      this.cx = c;
      this.primed = true;
    } else {
      // adaptive: snap faster on big swings, glide on small jitter
      const cur = Math.atan2(this.sx, this.cx) * DEG;
      let delta = Math.abs(((deg - cur + 540) % 360) - 180);
      const a = delta > 45 ? Math.min(0.5, this.smoothing * 3) : this.smoothing;
      this.sx += a * (s - this.sx);
      this.cx += a * (c - this.cx);
    }
    let h = Math.atan2(this.sx, this.cx) * DEG;
    if (h < 0) h += 360;
    return h;
  }
}
