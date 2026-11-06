// Builds the compact, token-efficient context sent with every AI request.
// The app is offline-first, so the device holds the freshest data; the server
// still enforces a size cap and validates everything it returns.
import { addDays, startOfWeek, localDate } from './dates';
import { EXERCISES, isAvailable } from './exercises';
import { activePain, baselineWeeklyKm, readiness, weeklyKmCap } from './guardrails';
import { e1rm, workingSets } from './progression';
import type { FitnessProfile, RecoveryFeedback, RunSession, ScheduledSession, WorkoutSession } from './types';

export interface CoachContextInput {
  profile: FitnessProfile;
  sessions: ScheduledSession[];
  workouts: WorkoutSession[];
  runs: RunSession[];
  recovery: RecoveryFeedback[];
  date: string;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function buildCoachContext(i: CoachContextInput) {
  const { profile: p, date } = i;
  const from = addDays(date, -21);
  const weekStart = startOfWeek(date);
  const baseline = baselineWeeklyKm(i.runs, p, date);
  const plan = i.sessions
    .filter((s) => s.date >= addDays(weekStart, -7) && s.date <= addDays(weekStart, 13))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((s) => ({
      id: s.id,
      date: s.date,
      kind: s.kind,
      title: s.title,
      status: s.status,
      ...(s.run ? { run: { type: s.run.runType, km: s.run.distanceKm, pace: [s.run.paceMinSecPerKm, s.run.paceMaxSecPerKm] } } : {}),
      ...(s.strength ? { lift: { focus: s.strength.focus, ex: s.strength.exercises.map((e) => `${e.exerciseId} ${e.sets}x${e.repsMin}-${e.repsMax}${e.targetWeightKg ? `@${e.targetWeightKg}` : ''}`) } } : {}),
    }));

  const workouts = i.workouts
    .filter((w) => w.endedAt && localDate(w.startedAt) >= from)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, 10)
    .map((w) => ({
      date: localDate(w.startedAt),
      title: w.title,
      rpe: w.rpe,
      ex: w.exercises
        .map((e) => {
          const ss = workingSets(e.sets);
          if (!ss.length) return undefined;
          return `${e.exerciseId}: ${ss.map((s) => `${r1(s.weightKg)}x${s.reps}${s.rpe ? `@${s.rpe}` : ''}`).join(',')}`;
        })
        .filter(Boolean),
    }));

  const runs = i.runs
    .filter((r) => localDate(r.startedAt) >= from)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, 12)
    .map((r) => ({ date: localDate(r.startedAt), type: r.runType, km: r1(r.distanceKm), paceSecKm: Math.round(r.durationSec / r.distanceKm), rpe: r.rpe }));

  const bests: Record<string, number> = {};
  for (const w of i.workouts) for (const e of w.exercises) for (const s of workingSets(e.sets)) {
    const v = e1rm(s.weightKg, s.reps);
    if (v > (bests[e.exerciseId] ?? 0)) bests[e.exerciseId] = r1(v);
  }

  const recovery = i.recovery
    .filter((r) => r.date >= addDays(date, -7))
    .map((r) => ({ date: r.date, energy: r.energy, soreness: r.soreness, sleep: r.sleep, stress: r.stress, pain: r.pain, notes: r.notes?.slice(0, 140) }));

  return {
    today: date,
    profile: {
      name: p.name,
      age: p.age,
      weightKg: p.weightKg,
      experience: p.experience,
      goals: p.goals,
      sessionMinutes: p.sessionMinutes,
      liftDays: p.liftDays,
      runDays: p.runDays,
      split: p.split,
      equipment: p.equipment,
      limitations: p.limitations || undefined,
      avoid: p.avoidExerciseIds,
      raceGoal: p.raceGoal,
      units: p.units,
    },
    limits: {
      baselineWeeklyKm: r1(baseline),
      maxWeeklyKm: weeklyKmCap(baseline, p.experience),
      maxLoadIncreasePct: 5,
      readiness: readiness(i.recovery, date),
      activePain: activePain(i.recovery, date),
    },
    exerciseLibrary: EXERCISES.filter((e) => isAvailable(e, p.equipment) && !p.avoidExerciseIds.includes(e.id)).map((e) => e.id),
    estimatedE1RM: bests,
    plan,
    recentWorkouts: workouts,
    recentRuns: runs,
    recovery,
  };
}

export type CoachContext = ReturnType<typeof buildCoachContext>;
