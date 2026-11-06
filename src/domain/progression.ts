// Strength progression: double progression with conservative load caps.
import { getExercise } from './exercises';
import type { LoggedSet, PlannedExercise, Units, WorkoutSession } from './types';
import { roundLoad } from './units';

/** Max allowed single-step load increase (fraction of last working weight). */
export const MAX_LOAD_STEP = 0.05;

/** Epley estimated one-rep max. Ignores sets above 12 reps (poor predictor). */
export function e1rm(weightKg: number, reps: number): number {
  if (reps <= 0 || weightKg <= 0) return 0;
  if (reps === 1) return weightKg;
  const r = Math.min(reps, 12);
  return weightKg * (1 + r / 30);
}

export function workingSets(sets: LoggedSet[]): LoggedSet[] {
  return sets.filter((s) => s.completed && !s.warmup && s.reps > 0);
}

/** Most recent completed performance of an exercise, newest first. */
export function lastPerformance(
  exerciseId: string,
  workouts: WorkoutSession[],
  beforeIso?: string,
): { workout: WorkoutSession; sets: LoggedSet[] } | undefined {
  const sorted = [...workouts]
    .filter((w) => w.endedAt && (!beforeIso || w.startedAt < beforeIso))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  for (const w of sorted) {
    const le = w.exercises.find((e) => e.exerciseId === exerciseId);
    const sets = le ? workingSets(le.sets) : [];
    if (sets.length) return { workout: w, sets };
  }
  return undefined;
}

export interface LoadRecommendation {
  weightKg?: number;
  repsTarget: number;
  reason: string;
  change: 'increase' | 'hold' | 'decrease' | 'new';
}

/**
 * Double progression:
 *  – every working set hit the top of the rep range at ≤ target RPE → add load
 *  – two or more sets fell short of the bottom of the range → reduce ~5%
 *  – otherwise keep the load and chase one more rep
 */
export function recommendLoad(
  planned: Pick<PlannedExercise, 'exerciseId' | 'repsMin' | 'repsMax' | 'targetRpe'>,
  lastSets: LoggedSet[] | undefined,
  units: Units,
): LoadRecommendation {
  const sets = lastSets ? workingSets(lastSets) : [];
  if (!sets.length) {
    return { repsTarget: planned.repsMin, change: 'new', reason: 'No history yet — pick a weight you could lift for 2–3 more reps.' };
  }
  const top = Math.max(...sets.map((s) => s.weightKg));
  const atTop = sets.filter((s) => s.weightKg === top);
  const targetRpe = planned.targetRpe ?? 8;
  const allHitTop = atTop.every((s) => s.reps >= planned.repsMax && (s.rpe === undefined || s.rpe <= targetRpe + 0.5));
  const misses = atTop.filter((s) => s.reps < planned.repsMin).length;

  if (top === 0) {
    // Bodyweight movement: progress reps instead of load.
    const best = Math.max(...sets.map((s) => s.reps));
    return { weightKg: 0, repsTarget: Math.min(best + 1, planned.repsMax + 5), change: 'increase', reason: 'Bodyweight — add a rep per set.' };
  }

  if (allHitTop) {
    const region = getExercise(planned.exerciseId)?.region ?? 'upper';
    const baseStep = region === 'lower' ? 5 : 2.5;
    const step = Math.min(baseStep, Math.max(top * MAX_LOAD_STEP, 2.5));
    const next = roundLoad(top + step, units);
    return {
      weightKg: next > top ? next : top,
      repsTarget: planned.repsMin,
      change: next > top ? 'increase' : 'hold',
      reason: `Hit ${planned.repsMax} reps on every set — add a small load step.`,
    };
  }
  if (misses >= 2) {
    return {
      weightKg: roundLoad(top * 0.95, units),
      repsTarget: planned.repsMin,
      change: 'decrease',
      reason: 'Missed the rep range on multiple sets — back off ~5% and rebuild.',
    };
  }
  const bestReps = Math.max(...atTop.map((s) => s.reps));
  return {
    weightKg: top,
    repsTarget: Math.min(planned.repsMax, Math.max(planned.repsMin, bestReps + 1)),
    change: 'hold',
    reason: 'Same weight — aim for one more rep than last time.',
  };
}

/** Clamp a proposed target weight to the progression limit relative to history. */
export function clampTargetWeight(proposedKg: number, lastTopKg: number | undefined, units: Units): number {
  if (!lastTopKg || lastTopKg <= 0) return proposedKg;
  const cap = roundLoad(lastTopKg + Math.max(lastTopKg * MAX_LOAD_STEP, 2.5), units);
  return Math.min(proposedKg, cap);
}

export function sessionVolumeKg(w: WorkoutSession): number {
  return w.exercises.reduce(
    (acc, e) => acc + workingSets(e.sets).reduce((a, s) => a + s.weightKg * s.reps, 0),
    0,
  );
}
