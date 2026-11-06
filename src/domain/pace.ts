import type { FitnessProfile, RunType } from './types';

/** Riegel race-time prediction: t2 = t1 · (d2/d1)^1.06 */
export function riegel(seconds: number, fromKm: number, toKm: number): number {
  return seconds * Math.pow(toKm / fromKm, 1.06);
}

/**
 * Estimate current 5K pace (sec/km) from the best signal available:
 * recent race times → comfortable easy pace → experience default.
 */
export function estimate5kPace(profile: Pick<FitnessProfile, 'raceTimes' | 'easyPaceSecPerKm' | 'experience'>): number {
  const races = profile.raceTimes.filter((r) => r.distanceKm > 0 && r.seconds > 0);
  if (races.length) {
    const preds = races.map((r) => riegel(r.seconds, r.distanceKm, 5) / 5);
    return Math.min(...preds);
  }
  if (profile.easyPaceSecPerKm) return profile.easyPaceSecPerKm / 1.28;
  return { beginner: 420, intermediate: 330, advanced: 270 }[profile.experience];
}

/** Pace range [fast, slow] in sec/km for a given run type. */
export function paceZone(fiveKPace: number, type: RunType): [number, number] {
  const z: Record<RunType, [number, number]> = {
    recovery: [1.35, 1.5],
    easy: [1.22, 1.35],
    long: [1.2, 1.32],
    tempo: [1.06, 1.12],
    intervals: [0.96, 1.02],
    hills: [1.05, 1.15],
    race: [0.98, 1.03],
  };
  const [a, b] = z[type];
  return [Math.round(fiveKPace * a), Math.round(fiveKPace * b)];
}
