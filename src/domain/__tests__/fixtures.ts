import type { FitnessProfile, LoggedSet, RunSession, WorkoutSession } from '../types';

export const profile = (over: Partial<FitnessProfile> = {}): FitnessProfile => ({
  name: 'Test',
  experience: 'intermediate',
  activityLevel: 'moderate',
  goals: ['hybrid'],
  trainingDaysPerWeek: 6,
  liftDays: [0, 2, 4],
  runDays: [1, 3, 5],
  sessionMinutes: 60,
  equipment: ['barbell', 'dumbbell', 'bench', 'cable', 'machine', 'pullup_bar'],
  weeklyRunKm: 20,
  easyPaceSecPerKm: 360,
  raceTimes: [],
  split: 'auto',
  limitations: '',
  avoidExerciseIds: [],
  units: 'metric',
  ...over,
});

export const set = (weightKg: number, reps: number, rpe?: number): LoggedSet => ({ id: `${weightKg}-${reps}-${Math.random()}`, weightKg, reps, rpe, completed: true });

export const workout = (date: string, exerciseId: string, sets: LoggedSet[], id = `w-${date}-${exerciseId}`): WorkoutSession => ({
  id,
  title: 'Test',
  startedAt: `${date}T10:00:00.000Z`,
  endedAt: `${date}T11:00:00.000Z`,
  exercises: [{ id: `${id}-e`, exerciseId, restSec: 120, sets }],
  updatedAt: `${date}T11:00:00.000Z`,
});

export const run = (date: string, km: number, paceSec = 330, over: Partial<RunSession> = {}): RunSession => ({
  id: `r-${date}-${km}`,
  runType: 'easy',
  startedAt: `${date}T07:00:00.000Z`,
  durationSec: Math.round(km * paceSec),
  distanceKm: km,
  source: 'manual',
  updatedAt: `${date}T08:00:00.000Z`,
  ...over,
});
