// GPS track processing: filters noisy fixes, computes distance, splits and
// elevation gain. Designed to degrade gracefully on signal loss.
import type { RoutePoint, Split, Units } from './types';
import { KM_PER_MI } from './units';

const R = 6371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const GPS_LIMITS = {
  maxAccuracyM: 35, // drop fixes worse than this
  maxSpeedMps: 9, // ~1:51/km — faster implies a GPS jump
  minStepM: 2, // ignore jitter while standing
  gapMs: 30_000, // longer gaps are treated as signal loss (no distance credited)
};

/** Whether a new point should be accepted relative to the last accepted point. */
export function acceptPoint(prev: RoutePoint | undefined, p: RoutePoint): { ok: boolean; meters: number } {
  if (p.acc !== undefined && p.acc > GPS_LIMITS.maxAccuracyM) return { ok: false, meters: 0 };
  if (!prev) return { ok: true, meters: 0 };
  const m = haversineM(prev, p);
  const dt = (p.t - prev.t) / 1000;
  if (dt <= 0) return { ok: false, meters: 0 };
  if (m < GPS_LIMITS.minStepM) return { ok: false, meters: 0 };
  if (m / dt > GPS_LIMITS.maxSpeedMps) return { ok: false, meters: 0 };
  // After signal loss, accept the point to resume the track but credit no distance.
  if (p.t - prev.t > GPS_LIMITS.gapMs) return { ok: true, meters: 0 };
  return { ok: true, meters: m };
}

export function filterTrack(points: RoutePoint[]): { points: RoutePoint[]; meters: number[] } {
  const out: RoutePoint[] = [];
  const meters: number[] = [];
  for (const p of [...points].sort((a, b) => a.t - b.t)) {
    const { ok, meters: m } = acceptPoint(out[out.length - 1], p);
    if (ok) {
      out.push(p);
      meters.push(m);
    }
  }
  return { points: out, meters };
}

export function trackDistanceKm(points: RoutePoint[]): number {
  return filterTrack(points).meters.reduce((a, b) => a + b, 0) / 1000;
}

/**
 * Splits at each full km (or mile). `pausedRanges` are [start, end] epoch ms
 * intervals excluded from timing.
 */
export function computeSplits(points: RoutePoint[], units: Units, pausedRanges: [number, number][] = []): Split[] {
  const { points: pts, meters } = filterTrack(points);
  if (pts.length < 2) return [];
  const unitM = units === 'metric' ? 1000 : KM_PER_MI * 1000;
  const pausedBetween = (a: number, b: number) =>
    pausedRanges.reduce((acc, [s, e]) => acc + Math.max(0, Math.min(b, e) - Math.max(a, s)), 0);
  const splits: Split[] = [];
  let cum = 0;
  let nextBoundary = unitM;
  let splitStart = pts[0].t;
  for (let i = 1; i < pts.length; i++) {
    const m = meters[i];
    const t0 = pts[i - 1].t;
    const t1 = pts[i].t;
    while (m > 0 && cum + m >= nextBoundary) {
      // Interpolate the moment the boundary was crossed.
      const crossT = t0 + (t1 - t0) * ((nextBoundary - cum) / m);
      const secs = (crossT - splitStart - pausedBetween(splitStart, crossT)) / 1000;
      splits.push({ index: splits.length + 1, distanceKm: unitM / 1000, seconds: Math.round(secs) });
      splitStart = crossT;
      nextBoundary += unitM;
    }
    cum += m;
  }
  const lastT = pts[pts.length - 1].t;
  const remainder = cum - (nextBoundary - unitM);
  if (remainder > 50) {
    splits.push({
      index: splits.length + 1,
      distanceKm: remainder / 1000,
      seconds: Math.round((lastT - splitStart - pausedBetween(splitStart, lastT)) / 1000),
    });
  }
  return splits;
}

/** Elevation gain with a 3 m hysteresis to suppress barometric/GPS noise. */
export function elevationGainM(points: RoutePoint[]): number | undefined {
  const alts = points.map((p) => p.alt).filter((a): a is number => typeof a === 'number');
  if (alts.length < 2) return undefined;
  let gain = 0;
  let ref = alts[0];
  for (const a of alts) {
    if (a - ref >= 3) {
      gain += a - ref;
      ref = a;
    } else if (ref - a >= 3) {
      ref = a;
    }
  }
  return Math.round(gain);
}

/**
 * Current pace (sec/km) over the most recent ~150 m, or over the last 20 s
 * when fewer metres are available, so it appears within the first minute.
 */
export function currentPace(points: RoutePoint[]): number | undefined {
  const { points: pts, meters } = filterTrack(points.slice(-300));
  if (pts.length < 2) return undefined;
  const last = pts[pts.length - 1].t;
  let m = 0;
  for (let i = pts.length - 1; i > 0; i--) {
    m += meters[i];
    const sec = (last - pts[i - 1].t) / 1000;
    if (m >= 150 || (sec >= 20 && m >= 30)) return sec / (m / 1000);
  }
  return undefined;
}
