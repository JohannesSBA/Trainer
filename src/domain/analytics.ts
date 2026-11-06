import { addDays, diffDays, startOfWeek, today, localDate } from './dates';
import { getExercise } from './exercises';
import { e1rm, sessionVolumeKg, workingSets } from './progression';
import type {
  MuscleGroup,
  PersonalRecord,
  RecoveryFeedback,
  RunSession,
  ScheduledSession,
  WorkoutSession,
} from './types';

export interface WeekBucket {
  weekStart: string;
  value: number;
}

export function lastNWeeks(n: number, ref = today()): string[] {
  const cur = startOfWeek(ref);
  return Array.from({ length: n }, (_, i) => addDays(cur, -7 * (n - 1 - i)));
}

function bucket<T>(items: T[], date: (t: T) => string, value: (t: T) => number, weeks: string[]): WeekBucket[] {
  const m = new Map(weeks.map((w) => [w, 0]));
  for (const it of items) {
    const w = startOfWeek(date(it));
    if (m.has(w)) m.set(w, (m.get(w) ?? 0) + value(it));
  }
  return weeks.map((w) => ({ weekStart: w, value: m.get(w) ?? 0 }));
}

const done = (w: WorkoutSession) => !!w.endedAt;

export const weeklyVolume = (ws: WorkoutSession[], weeks: string[]) =>
  bucket(ws.filter(done), (w) => localDate(w.startedAt), sessionVolumeKg, weeks);
export const weeklyWorkouts = (ws: WorkoutSession[], weeks: string[]) =>
  bucket(ws.filter(done), (w) => localDate(w.startedAt), () => 1, weeks);
export const weeklyKm = (rs: RunSession[], weeks: string[]) => bucket(rs, (r) => localDate(r.startedAt), (r) => r.distanceKm, weeks);
export const weeklyRuns = (rs: RunSession[], weeks: string[]) => bucket(rs, (r) => localDate(r.startedAt), () => 1, weeks);
export const weeklyMinutes = (ws: WorkoutSession[], rs: RunSession[], weeks: string[]) => {
  const a = bucket(ws.filter(done), (w) => localDate(w.startedAt), (w) => (Date.parse(w.endedAt!) - Date.parse(w.startedAt)) / 60000, weeks);
  const b = bucket(rs, (r) => localDate(r.startedAt), (r) => r.durationSec / 60, weeks);
  return a.map((x, i) => ({ weekStart: x.weekStart, value: x.value + b[i].value }));
};

export function weeklyAvgPace(rs: RunSession[], weeks: string[]): WeekBucket[] {
  const km = weeklyKm(rs, weeks);
  const sec = bucket(rs, (r) => localDate(r.startedAt), (r) => r.durationSec, weeks);
  return weeks.map((w, i) => ({ weekStart: w, value: km[i].value > 0 ? sec[i].value / km[i].value : 0 }));
}

/** Working sets per primary muscle (secondary muscles count half). */
export function muscleDistribution(ws: WorkoutSession[], sinceDate: string): Record<MuscleGroup, number> {
  const out = {} as Record<MuscleGroup, number>;
  for (const w of ws.filter(done)) {
    if (localDate(w.startedAt) < sinceDate) continue;
    for (const e of w.exercises) {
      const ex = getExercise(e.exerciseId);
      if (!ex) continue;
      const n = workingSets(e.sets).length;
      out[ex.primary] = (out[ex.primary] ?? 0) + n;
      for (const s of ex.secondary) out[s] = (out[s] ?? 0) + n / 2;
    }
  }
  return out;
}

export function adherence(sessions: ScheduledSession[], from: string, to: string) {
  const relevant = sessions.filter((s) => s.kind !== 'rest' && s.date >= from && s.date <= to);
  const planned = relevant.length;
  const completed = relevant.filter((s) => s.status === 'completed').length;
  const partial = relevant.filter((s) => s.status === 'partial').length;
  const skipped = relevant.filter((s) => s.status === 'skipped').length;
  return { planned, completed, partial, skipped, rate: planned ? (completed + partial * 0.5) / planned : 0 };
}

/** Consecutive weeks (ending this or last week) with at least one completed activity. */
export function weekStreak(ws: WorkoutSession[], rs: RunSession[], ref = today()): number {
  const weeks = new Set([...ws.filter(done).map((w) => startOfWeek(localDate(w.startedAt))), ...rs.map((r) => startOfWeek(localDate(r.startedAt)))]);
  let w = startOfWeek(ref);
  if (!weeks.has(w)) w = addDays(w, -7);
  let n = 0;
  while (weeks.has(w)) {
    n++;
    w = addDays(w, -7);
  }
  return n;
}

/** Consecutive days with any activity, ending today or yesterday. */
export function dayStreak(ws: WorkoutSession[], rs: RunSession[], ref = today()): number {
  const days = new Set([...ws.filter(done).map((w) => localDate(w.startedAt)), ...rs.map((r) => localDate(r.startedAt))]);
  let d = ref;
  if (!days.has(d)) d = addDays(d, -1);
  let n = 0;
  while (days.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

export const RUN_PR_DISTANCES = [1, 5, 10, 21.0975, 42.195];

/** Recompute PRs from history: best e1RM and heaviest set per exercise; fastest run at standard distances. */
export function computePRs(ws: WorkoutSession[], rs: RunSession[]): PersonalRecord[] {
  const best = new Map<string, PersonalRecord>();
  const consider = (pr: PersonalRecord, lowerIsBetter = false) => {
    const cur = best.get(pr.key);
    if (!cur || (lowerIsBetter ? pr.value < cur.value : pr.value > cur.value) || (pr.value === cur.value && pr.achievedAt < cur.achievedAt)) best.set(pr.key, pr);
  };
  for (const w of ws.filter(done)) {
    for (const e of w.exercises) {
      for (const s of workingSets(e.sets)) {
        if (s.weightKg <= 0) continue;
        consider({ key: `e1rm:${e.exerciseId}`, kind: 'e1rm', exerciseId: e.exerciseId, value: Math.round(e1rm(s.weightKg, s.reps) * 10) / 10, achievedAt: w.startedAt, sourceId: w.id });
        consider({ key: `max_weight:${e.exerciseId}`, kind: 'max_weight', exerciseId: e.exerciseId, value: s.weightKg, achievedAt: w.startedAt, sourceId: w.id });
      }
    }
  }
  for (const r of rs) {
    if (r.distanceKm <= 0 || r.durationSec <= 0) continue;
    for (const d of RUN_PR_DISTANCES) {
      // Whole-run estimate: only runs that covered the distance (within 2%) count; pace scaled to distance.
      if (r.distanceKm >= d * 0.98 && r.distanceKm <= d * 1.15) {
        const sec = Math.round((r.durationSec / r.distanceKm) * d);
        consider({ key: `run_best:${d}`, kind: 'run_best', distanceKm: d, value: sec, achievedAt: r.startedAt, sourceId: r.id }, true);
      }
    }
  }
  return [...best.values()];
}

/** PR keys newly set by a given workout or run compared to prior history. */
export function newPRsFor(sourceId: string, ws: WorkoutSession[], rs: RunSession[]): PersonalRecord[] {
  return computePRs(ws, rs).filter((p) => p.sourceId === sourceId && p.kind !== 'max_weight');
}

export function exerciseProgress(exerciseId: string, ws: WorkoutSession[]) {
  return ws
    .filter(done)
    .map((w) => {
      const e = w.exercises.find((x) => x.exerciseId === exerciseId);
      const sets = e ? workingSets(e.sets) : [];
      if (!sets.length) return undefined;
      return { date: localDate(w.startedAt), e1rm: Math.max(...sets.map((s) => e1rm(s.weightKg, s.reps))), top: Math.max(...sets.map((s) => s.weightKg)) };
    })
    .filter((x): x is { date: string; e1rm: number; top: number } => !!x)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function recoveryTrend(rec: RecoveryFeedback[], days = 28, ref = today()) {
  return rec
    .filter((r) => diffDays(ref, r.date) < days && diffDays(ref, r.date) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => ({ date: r.date, readiness: (r.energy + (6 - r.soreness) + r.sleep + (6 - r.stress)) / 20 }));
}
