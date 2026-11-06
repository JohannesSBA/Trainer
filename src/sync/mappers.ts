// Local ↔ Postgres row mapping. Kept explicit so the schema is the contract.
import type { Recommendation } from '@/domain/changes';
import type {
  Exercise,
  FitnessProfile,
  RecoveryFeedback,
  RoutePoint,
  RunSession,
  ScheduledSession,
  WorkoutSession,
  WorkoutTemplate,
} from '@/domain/types';

type Row = Record<string, unknown>;

export const sessionToRow = (s: ScheduledSession, uid: string): Row => ({
  id: s.id,
  user_id: uid,
  date: s.date,
  kind: s.kind,
  title: s.title,
  status: s.status,
  source: s.source,
  strength: s.strength ?? null,
  run: s.run ?? null,
  notes: s.notes ?? null,
  est_minutes: s.estMinutes ?? null,
  completed_ref: s.completedRef ?? null,
  deleted_at: null,
  updated_at: s.updatedAt,
});

export const rowToSession = (r: Row): ScheduledSession => ({
  id: r.id as string,
  date: r.date as string,
  kind: r.kind as ScheduledSession['kind'],
  title: r.title as string,
  status: r.status as ScheduledSession['status'],
  source: r.source as ScheduledSession['source'],
  strength: (r.strength as ScheduledSession['strength']) ?? undefined,
  run: (r.run as ScheduledSession['run']) ?? undefined,
  notes: (r.notes as string) ?? undefined,
  estMinutes: (r.est_minutes as number) ?? undefined,
  completedRef: (r.completed_ref as ScheduledSession['completedRef']) ?? undefined,
  updatedAt: r.updated_at as string,
});

export function workoutToRows(w: WorkoutSession, uid: string) {
  const workout: Row = {
    id: w.id,
    user_id: uid,
    scheduled_session_id: w.scheduledSessionId ?? null,
    template_id: w.templateId ?? null,
    title: w.title,
    started_at: w.startedAt,
    ended_at: w.endedAt ?? null,
    notes: w.notes ?? null,
    rpe: w.rpe ?? null,
    deleted_at: null,
    updated_at: w.updatedAt,
  };
  const exercises: Row[] = w.exercises.map((e, i) => ({
    id: e.id,
    workout_id: w.id,
    user_id: uid,
    exercise_id: e.exerciseId,
    position: i,
    rest_sec: e.restSec,
    planned_sets: e.plannedSets ?? null,
    planned_reps_min: e.plannedRepsMin ?? null,
    planned_reps_max: e.plannedRepsMax ?? null,
    notes: e.notes ?? null,
  }));
  const sets: Row[] = w.exercises.flatMap((e) =>
    e.sets.map((s, i) => ({
      id: s.id,
      workout_exercise_id: e.id,
      user_id: uid,
      position: i,
      weight_kg: s.weightKg,
      reps: s.reps,
      rpe: s.rpe ?? null,
      completed: s.completed,
      warmup: !!s.warmup,
    })),
  );
  return { workout, exercises, sets };
}

export function rowsToWorkout(w: Row, exercises: Row[], sets: Row[]): WorkoutSession {
  return {
    id: w.id as string,
    scheduledSessionId: (w.scheduled_session_id as string) ?? undefined,
    templateId: (w.template_id as string) ?? undefined,
    title: w.title as string,
    startedAt: w.started_at as string,
    endedAt: (w.ended_at as string) ?? undefined,
    notes: (w.notes as string) ?? undefined,
    rpe: w.rpe != null ? Number(w.rpe) : undefined,
    updatedAt: w.updated_at as string,
    exercises: exercises
      .filter((e) => e.workout_id === w.id)
      .sort((a, b) => (a.position as number) - (b.position as number))
      .map((e) => ({
        id: e.id as string,
        exerciseId: e.exercise_id as string,
        restSec: e.rest_sec as number,
        plannedSets: (e.planned_sets as number) ?? undefined,
        plannedRepsMin: (e.planned_reps_min as number) ?? undefined,
        plannedRepsMax: (e.planned_reps_max as number) ?? undefined,
        notes: (e.notes as string) ?? undefined,
        sets: sets
          .filter((s) => s.workout_exercise_id === e.id)
          .sort((a, b) => (a.position as number) - (b.position as number))
          .map((s) => ({
            id: s.id as string,
            weightKg: Number(s.weight_kg),
            reps: s.reps as number,
            rpe: s.rpe != null ? Number(s.rpe) : undefined,
            completed: s.completed as boolean,
            warmup: (s.warmup as boolean) || undefined,
          })),
      })),
  };
}

export function runToRows(r: RunSession, uid: string) {
  const run: Row = {
    id: r.id,
    user_id: uid,
    scheduled_session_id: r.scheduledSessionId ?? null,
    run_type: r.runType,
    started_at: r.startedAt,
    duration_sec: Math.round(r.durationSec),
    distance_km: r.distanceKm,
    elevation_gain_m: r.elevationGainM ?? null,
    source: r.source,
    splits: r.splits ?? null,
    rpe: r.rpe ?? null,
    notes: r.notes ?? null,
    calories_est: r.caloriesEst ?? null,
    external_id: r.externalId ?? null,
    deleted_at: null,
    updated_at: r.updatedAt,
  };
  const points: Row[] = (r.route ?? []).map((p, i) => ({
    run_id: r.id,
    user_id: uid,
    seq: i,
    lat: p.lat,
    lng: p.lng,
    alt: p.alt ?? null,
    accuracy: p.acc ?? null,
    recorded_at: new Date(p.t).toISOString(),
  }));
  return { run, points };
}

export function rowsToRun(r: Row, points: Row[]): RunSession {
  const route: RoutePoint[] = points
    .filter((p) => p.run_id === r.id)
    .sort((a, b) => (a.seq as number) - (b.seq as number))
    .map((p) => ({ lat: p.lat as number, lng: p.lng as number, alt: (p.alt as number) ?? undefined, acc: (p.accuracy as number) ?? undefined, t: Date.parse(p.recorded_at as string) }));
  return {
    id: r.id as string,
    scheduledSessionId: (r.scheduled_session_id as string) ?? undefined,
    runType: r.run_type as RunSession['runType'],
    startedAt: r.started_at as string,
    durationSec: r.duration_sec as number,
    distanceKm: Number(r.distance_km),
    elevationGainM: r.elevation_gain_m != null ? Number(r.elevation_gain_m) : undefined,
    source: r.source as RunSession['source'],
    splits: (r.splits as RunSession['splits']) ?? undefined,
    rpe: r.rpe != null ? Number(r.rpe) : undefined,
    notes: (r.notes as string) ?? undefined,
    caloriesEst: (r.calories_est as number) ?? undefined,
    externalId: (r.external_id as string) ?? undefined,
    route: route.length ? route : undefined,
    updatedAt: r.updated_at as string,
  };
}

export const recoveryToRow = (r: RecoveryFeedback, uid: string): Row => ({
  id: r.id,
  user_id: uid,
  date: r.date,
  energy: r.energy,
  soreness: r.soreness,
  sleep: r.sleep,
  stress: r.stress,
  pain_area: r.pain?.area ?? null,
  pain_severity: r.pain?.severity ?? null,
  notes: r.notes ?? null,
  updated_at: r.updatedAt,
});

export const rowToRecovery = (r: Row): RecoveryFeedback => ({
  id: r.id as string,
  date: r.date as string,
  energy: r.energy as number,
  soreness: r.soreness as number,
  sleep: r.sleep as number,
  stress: r.stress as number,
  pain: r.pain_area ? { area: r.pain_area as string, severity: (r.pain_severity as number) ?? 0 } : undefined,
  notes: (r.notes as string) ?? undefined,
  updatedAt: r.updated_at as string,
});

export const templateToRow = (t: WorkoutTemplate, uid: string): Row => ({
  id: t.id,
  user_id: uid,
  name: t.name,
  focus: t.focus ?? null,
  exercises: t.exercises,
  deleted_at: null,
  updated_at: t.updatedAt,
});

export const rowToTemplate = (r: Row): WorkoutTemplate => ({
  id: r.id as string,
  name: r.name as string,
  focus: (r.focus as WorkoutTemplate['focus']) ?? undefined,
  exercises: r.exercises as WorkoutTemplate['exercises'],
  updatedAt: r.updated_at as string,
});

export const exerciseToRow = (e: Exercise, uid: string): Row => ({
  id: e.id,
  user_id: uid,
  name: e.name,
  primary_muscle: e.primary,
  secondary_muscles: e.secondary,
  equipment: e.equipment,
  region: e.region,
  pattern: e.pattern,
  compound: e.compound,
});

export const rowToExercise = (r: Row): Exercise => ({
  id: r.id as string,
  name: r.name as string,
  primary: r.primary_muscle as Exercise['primary'],
  secondary: (r.secondary_muscles as Exercise['secondary']) ?? [],
  equipment: (r.equipment as Exercise['equipment']) ?? [],
  region: r.region as Exercise['region'],
  pattern: r.pattern as Exercise['pattern'],
  compound: r.compound as boolean,
  custom: true,
});

export const profileToRow = (p: FitnessProfile, uid: string): Row => ({
  user_id: uid,
  experience: p.experience,
  units: p.units,
  data: p,
});

export const recommendationToRow = (r: Recommendation, uid: string): Row => ({
  id: r.id,
  user_id: uid,
  source: r.source,
  status: r.status,
  proposal: r.proposal,
  warnings: r.warnings,
  excluded: r.excluded ?? [],
  created_at: r.createdAt,
  decided_at: r.status === 'pending' ? null : new Date().toISOString(),
});

export const rowToRecommendation = (r: Row): Recommendation => ({
  id: r.id as string,
  source: r.source as Recommendation['source'],
  status: r.status as Recommendation['status'],
  proposal: r.proposal as Recommendation['proposal'],
  warnings: (r.warnings as Recommendation['warnings']) ?? [],
  excluded: (r.excluded as number[]) ?? [],
  createdAt: r.created_at as string,
});
