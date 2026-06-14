/* Compass controller — wires sensors, geolocation, WMM and bearing math to the DOM. */
import { geomag, decimalYear } from './wmm';
import {
  qiblaBearing,
  greatCircleDistance,
  sunBearings,
  angleDelta,
  norm360,
  KAABA_LAT,
  KAABA_LON,
} from './bearings';
import {
  cardinal,
  fmtDeg,
  fmtDD,
  fmtDMS,
  fmtMeters,
  fmtClock,
  fmtDeclination,
} from './format';
import { watchPosition, geoSupported, type Position } from './geo';
import {
  Compass,
  requestPermission,
  orientationSupported,
  needsPermissionGesture,
  type CompassReading,
} from './sensors';
import {
  loadSettings,
  saveSettings,
  isFirstVisit,
  markVisited,
  type Settings,
} from './store';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
const C = 200; // svg center

interface State {
  settings: Settings;
  pos: Position | null;
  decl: number | null;
  qiblaTrue: number | null;
  qiblaDist: number | null;
  sunriseTrue: number | null;
  sunsetTrue: number | null;
  sunrise: Date | null;
  sunset: Date | null;
  headingMag: number; // last smoothed magnetic heading
  accuracy: number | null;
  absolute: boolean;
  roseRot: number; // continuous (unwrapped) rotation in degrees
}

const state: State = {
  settings: { northRef: 'true', coordFormat: 'dd', showQibla: false, showSun: true },
  pos: null,
  decl: null,
  qiblaTrue: null,
  qiblaDist: null,
  sunriseTrue: null,
  sunsetTrue: null,
  sunrise: null,
  sunset: null,
  headingMag: 0,
  accuracy: null,
  absolute: false,
  roseRot: 0,
};

let compass: Compass | null = null;
let started = false;

// ── frame conversions ───────────────────────────────────────────────────────
/** Heading shown to the user, in the active reference frame. */
function displayHeading(): number {
  if (state.settings.northRef === 'true' && state.decl != null) {
    return norm360(state.headingMag + state.decl);
  }
  return state.headingMag;
}
/** Convert a true-north bearing into the active display frame. */
function toDisplayFrame(trueBearing: number): number {
  if (state.settings.northRef === 'magnetic' && state.decl != null) {
    return norm360(trueBearing - state.decl);
  }
  return trueBearing;
}

// ── rendering ────────────────────────────────────────────────────────────────
function setMarker(id: string, displayBearing: number | null, visible: boolean) {
  const el = $(id) as unknown as SVGGElement | null;
  if (!el) return;
  if (visible && displayBearing != null) {
    el.setAttribute('transform', `rotate(${displayBearing} ${C} ${C})`);
    el.setAttribute('visibility', 'visible');
  } else {
    el.setAttribute('visibility', 'hidden');
  }
}

function renderMarkers() {
  const hasGeo = state.pos != null && state.decl != null;
  setMarker(
    'qiblaMarker',
    state.qiblaTrue != null ? toDisplayFrame(state.qiblaTrue) : null,
    state.settings.showQibla && hasGeo && state.qiblaTrue != null
  );
  setMarker(
    'sunriseMarker',
    state.sunriseTrue != null ? toDisplayFrame(state.sunriseTrue) : null,
    state.settings.showSun && hasGeo && state.sunriseTrue != null
  );
  setMarker(
    'sunsetMarker',
    state.sunsetTrue != null ? toDisplayFrame(state.sunsetTrue) : null,
    state.settings.showSun && hasGeo && state.sunsetTrue != null
  );
}

function renderHeading() {
  const h = displayHeading();
  const rose = $('rose');
  if (rose) {
    // unwrap so the card never spins the long way round 359°→0°
    const targetRot = -h;
    state.roseRot += angleDelta(((state.roseRot % 360) + 360) % 360, ((targetRot % 360) + 360) % 360);
    rose.style.transform = `rotate(${state.roseRot}deg)`;
  }
  const val = $('headingValue');
  if (val) val.textContent = fmtDeg(h);
  const card = $('headingCardinal');
  if (card) card.textContent = cardinal(h);
}

function renderRefLabel() {
  const lbl = $('refLabel');
  if (lbl) lbl.textContent = state.settings.northRef === 'true' ? 'TRUE' : 'MAG';
  $('magBtn')?.setAttribute('aria-pressed', String(state.settings.northRef === 'magnetic'));
  $('trueBtn')?.setAttribute('aria-pressed', String(state.settings.northRef === 'true'));
  // disable TRUE if we have no declination yet
  const trueBtn = $('trueBtn') as HTMLButtonElement | null;
  if (trueBtn) trueBtn.disabled = state.decl == null;
}

function fmtCoord(lat: number, lon: number): string {
  if (state.settings.coordFormat === 'dms') {
    return `${fmtDMS(lat, true)}  ${fmtDMS(lon, false)}`;
  }
  return `${fmtDD(lat)}, ${fmtDD(lon)}`;
}

function renderData() {
  const p = state.pos;
  const set = (id: string, txt: string) => {
    const el = $(id);
    if (el) el.textContent = txt;
  };
  if (p) {
    set('coordValue', fmtCoord(p.lat, p.lon));
    set('altValue', fmtMeters(p.altitude));
    set('accValue', p.accuracy != null ? `±${fmtMeters(p.accuracy)}` : '—');
  } else {
    set('coordValue', '—');
    set('altValue', '—');
    set('accValue', '—');
  }
  set('declValue', state.decl != null ? fmtDeclination(state.decl) : '—');
  if (p && state.decl != null) {
    const g = geomag(p.lat, p.lon, (p.altitude ?? 0) / 1000);
    set('fieldValue', `${(g.totalIntensity / 1000).toFixed(1)} µT`);
    set('dipValue', `${g.inclination.toFixed(1)}°`);
  } else {
    set('fieldValue', '—');
    set('dipValue', '—');
  }
  set('sunriseTime', fmtClock(state.sunrise));
  set('sunsetTime', fmtClock(state.sunset));
  if (state.sunriseTrue != null) set('sunriseAz', fmtDeg(state.sunriseTrue));
  if (state.sunsetTrue != null) set('sunsetAz', fmtDeg(state.sunsetTrue));
  if (state.qiblaTrue != null) {
    set('qiblaValue', `${fmtDeg(state.qiblaTrue)} · ${(state.qiblaDist as number).toFixed(0)} km`);
  } else {
    set('qiblaValue', '—');
  }
}

function recomputePosition() {
  const p = state.pos;
  if (!p) {
    state.decl = state.qiblaTrue = state.sunriseTrue = state.sunsetTrue = null;
    renderRefLabel();
    renderData();
    renderMarkers();
    return;
  }
  state.decl = geomag(p.lat, p.lon, (p.altitude ?? 0) / 1000, decimalYear()).declination;
  state.qiblaTrue = qiblaBearing(p.lat, p.lon);
  state.qiblaDist = greatCircleDistance(p.lat, p.lon, KAABA_LAT, KAABA_LON);
  const sun = sunBearings(p.lat, p.lon);
  state.sunriseTrue = sun.sunriseAzimuth;
  state.sunsetTrue = sun.sunsetAzimuth;
  state.sunrise = sun.sunrise;
  state.sunset = sun.sunset;
  renderRefLabel();
  renderData();
  renderMarkers();
}

// ── sensor / geo plumbing ─────────────────────────────────────────────────────
function onReading(r: CompassReading) {
  state.headingMag = r.heading;
  state.accuracy = r.accuracy;
  state.absolute = r.absolute;
  renderHeading();
  updateAccuracyBadge(r);
}

function updateAccuracyBadge(r: CompassReading) {
  const badge = $('accuracyBadge');
  if (!badge) return;
  let label = 'OK';
  let level = 'ok';
  if (!r.absolute) {
    label = 'RELATIVE — needs true frame';
    level = 'bad';
  } else if (r.accuracy != null) {
    if (r.accuracy > 25) {
      label = `±${Math.round(r.accuracy)}° — calibrate`;
      level = 'bad';
    } else if (r.accuracy > 12) {
      label = `±${Math.round(r.accuracy)}°`;
      level = 'warn';
    } else {
      label = `±${Math.round(r.accuracy)}°`;
      level = 'ok';
    }
  }
  badge.textContent = label;
  badge.dataset.level = level;
  const hint = $('calibrateHint');
  if (hint) hint.style.display = level === 'bad' ? '' : 'none';
}

function applyPosition(p: Position) {
  state.pos = p;
  recomputePosition();
}

// ── actions ───────────────────────────────────────────────────────────────────
async function startSensors() {
  if (started) return;
  const perm = await requestPermission();
  if (perm === 'denied') {
    showToast('Compass permission denied. You can still use location features.');
  }
  if (orientationSupported() && perm !== 'denied') {
    compass = new Compass(onReading);
    compass.start();
  } else if (!orientationSupported()) {
    showToast('No motion sensor here — showing location data only. Open on a phone for live heading.');
  }
  if (geoSupported()) {
    watchPosition(applyPosition, () => {
      showToast('Location unavailable. Tap “Set location” to enter coordinates.');
    });
  }
  started = true;
  $('gate')?.classList.add('hidden');
  markVisited();
}

function showToast(msg: string) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  window.clearTimeout((t as any)._tid);
  (t as any)._tid = window.setTimeout(() => t.classList.remove('show'), 3600);
}

function openCalib() {
  $('calibModal')?.classList.remove('hidden');
  compass?.reset();
}
function closeCalib() {
  $('calibModal')?.classList.add('hidden');
}

function manualLocation() {
  const raw = prompt('Enter latitude, longitude (decimal degrees):', state.pos ? `${state.pos.lat}, ${state.pos.lon}` : '');
  if (!raw) return;
  const m = raw.split(/[, ]+/).map((s) => parseFloat(s.trim()));
  if (m.length < 2 || !isFinite(m[0]) || !isFinite(m[1])) {
    showToast('Could not parse coordinates.');
    return;
  }
  applyPosition({
    lat: Math.max(-90, Math.min(90, m[0])),
    lon: Math.max(-180, Math.min(180, m[1])),
    altitude: null,
    accuracy: null,
    altitudeAccuracy: null,
    speed: null,
    heading: null,
    timestamp: Date.now(),
  });
  showToast('Location set manually.');
}

// ── wire up ───────────────────────────────────────────────────────────────────
function init() {
  state.settings = loadSettings();

  renderRefLabel();
  renderData();

  // toggles
  $('qiblaToggle')?.setAttribute('aria-pressed', String(state.settings.showQibla));
  $('sunToggle')?.setAttribute('aria-pressed', String(state.settings.showSun));
  $('coordFmtBtn')!.textContent = state.settings.coordFormat.toUpperCase();

  // events
  $('enableBtn')?.addEventListener('click', startSensors);
  $('magBtn')?.addEventListener('click', () => {
    state.settings.northRef = 'magnetic';
    saveSettings(state.settings);
    renderRefLabel();
    renderMarkers();
    renderHeading();
  });
  $('trueBtn')?.addEventListener('click', () => {
    if (state.decl == null) {
      showToast('Enable location to use true north.');
      return;
    }
    state.settings.northRef = 'true';
    saveSettings(state.settings);
    renderRefLabel();
    renderMarkers();
    renderHeading();
  });

  $('qiblaToggle')?.addEventListener('click', () => {
    state.settings.showQibla = !state.settings.showQibla;
    saveSettings(state.settings);
    $('qiblaToggle')?.setAttribute('aria-pressed', String(state.settings.showQibla));
    renderMarkers();
  });
  $('sunToggle')?.addEventListener('click', () => {
    state.settings.showSun = !state.settings.showSun;
    saveSettings(state.settings);
    $('sunToggle')?.setAttribute('aria-pressed', String(state.settings.showSun));
    renderMarkers();
  });
  $('coordFmtBtn')?.addEventListener('click', () => {
    state.settings.coordFormat = state.settings.coordFormat === 'dd' ? 'dms' : 'dd';
    saveSettings(state.settings);
    $('coordFmtBtn')!.textContent = state.settings.coordFormat.toUpperCase();
    renderData();
  });
  $('copyCoordBtn')?.addEventListener('click', async () => {
    if (!state.pos) return showToast('No location yet.');
    try {
      await navigator.clipboard.writeText(`${state.pos.lat}, ${state.pos.lon}`);
      showToast('Coordinates copied');
    } catch {
      showToast('Copy failed');
    }
  });
  $('calibrateBtn')?.addEventListener('click', openCalib);
  $('calibClose')?.addEventListener('click', closeCalib);
  $('manualBtn')?.addEventListener('click', manualLocation);

  // recompute markers if device screen rotates
  window.addEventListener('orientationchange', () => setTimeout(renderHeading, 300));

  // Auto-enable the compass on load wherever the browser allows it.
  // iOS Safari is the one platform that requires an explicit user tap to grant
  // motion-sensor access — there we keep the "Enable compass" gate. Everywhere
  // else (Android, desktop) we start sensors + geolocation immediately.
  if (!needsPermissionGesture()) {
    startSensors();
  }

  // first-visit calibration wizard
  if (isFirstVisit()) setTimeout(openCalib, 400);

  // PWA install
  let deferredPrompt: any = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    $('installBtn')?.removeAttribute('hidden');
  });
  $('installBtn')?.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    $('installBtn')?.setAttribute('hidden', '');
  });

}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
