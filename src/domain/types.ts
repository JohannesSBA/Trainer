// Core domain types. Pure TypeScript — no React Native imports — so the same
// logic runs in the app, in Jest, and (copied) in Supabase Edge Functions.

export type Units = 'metric' | 'imperial';
export type Goal = 'muscle' | 'strength' | 'endurance' | 'weight_loss' | 'general' | 'hybrid';
export type Experience = 'beginner' | 'intermediate' | 'advanced';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'very_active';
export type TrainingSplit = 'auto' | 'full_body' | 'upper_lower' | 'ppl';
/** 0 = Monday … 6 = Sunday */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type Equipment =
  | 'barbell'
  | 'dumbbell'
  | 'machine'
  | 'cable'
  | 'kettlebell'
  | 'bands'
  | 'pullup_bar'
  | 'bench'
  | 'bodyweight';

export type MuscleGroup =
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'biceps'
  | 'triceps'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'calves'
  | 'core';

export interface RaceTime {
  distanceKm: number;
  seconds: number;
}

export interface RaceGoal {
  name: string;
  date?: string; // YYYY-MM-DD
  distanceKm: number;
  targetSeconds?: number;
}

export interface FitnessProfile {
  name: string;
  age?: number;
  heightCm?: number;
  weightKg?: number;
  experience: Experience;
  activityLevel: ActivityLevel;
  goals: Goal[];
  trainingDaysPerWeek: number;
  liftDays: Weekday[];
  runDays: Weekday[];
  sessionMinutes: number;
  equipment: Equipment[];
  weeklyRunKm: number;
  easyPaceSecPerKm?: number;
  raceTimes: RaceTime[];
  raceGoal?: RaceGoal;
  split: TrainingSplit;
  limitations: string;
  avoidExerciseIds: string[];
  units: Units;
}

export interface Exercise {
  id: string;
  name: string;
  primary: MuscleGroup;
  secondary: MuscleGroup[];
  equipment: Equipment[];
  /** 'upper' or 'lower' drives load-increment size. */
  region: 'upper' | 'lower' | 'core';
  pattern:
    | 'horizontal_push'
    | 'vertical_push'
    | 'horizontal_pull'
    | 'vertical_pull'
    | 'squat'
    | 'hinge'
    | 'lunge'
    | 'isolation'
    | 'core'
    | 'carry';
  compound: boolean;
  custom?: boolean;
}

export type SessionKind = 'strength' | 'run' | 'rest' | 'mobility';
export type RunType = 'easy' | 'recovery' | 'long' | 'tempo' | 'intervals' | 'hills' | 'race';
export type StrengthFocus = 'upper' | 'lower' | 'full' | 'push' | 'pull' | 'legs';
export type SessionStatus = 'planned' | 'completed' | 'skipped' | 'partial';
export type SessionSource = 'deterministic' | 'ai' | 'manual';

export interface PlannedExercise {
  exerciseId: string;
  sets: number;
  repsMin: number;
  repsMax: number;
  targetRpe?: number;
  targetWeightKg?: number;
  restSec: number;
  note?: string;
}

export interface StrengthPrescription {
  focus: StrengthFocus;
  exercises: PlannedExercise[];
}

export interface RunPrescription {
  runType: RunType;
  distanceKm?: number;
  durationMin?: number;
  paceMinSecPerKm?: number; // faster bound
  paceMaxSecPerKm?: number; // slower bound
  warmup?: string;
  cooldown?: string;
  structure: string[];
  purpose: string;
}

export interface ScheduledSession {
  id: string;
  date: string; // YYYY-MM-DD (local)
  kind: SessionKind;
  title: string;
  strength?: StrengthPrescription;
  run?: RunPrescription;
  status: SessionStatus;
  completedRef?: { type: 'workout' | 'run'; id: string };
  source: SessionSource;
  notes?: string;
  estMinutes?: number;
  updatedAt: string;
}

export interface LoggedSet {
  id: string;
  weightKg: number;
  reps: number;
  rpe?: number;
  completed: boolean;
  warmup?: boolean;
}

export interface LoggedExercise {
  id: string;
  exerciseId: string;
  plannedSets?: number;
  plannedRepsMin?: number;
  plannedRepsMax?: number;
  restSec: number;
  notes?: string;
  /** Coach/planner hint for this exercise (read-only, not synced). */
  planNote?: string;
  sets: LoggedSet[];
}

export interface WorkoutSession {
  id: string;
  scheduledSessionId?: string;
  templateId?: string;
  title: string;
  startedAt: string; // ISO
  endedAt?: string;
  notes?: string;
  rpe?: number;
  exercises: LoggedExercise[];
  updatedAt: string;
}

export interface RoutePoint {
  lat: number;
  lng: number;
  alt?: number;
  t: number; // epoch ms
  acc?: number;
}

export interface Split {
  index: number; // 1-based
  distanceKm: number; // split length (1 km or 1.609 km); last may be partial
  seconds: number;
}

export type RunSource = 'gps' | 'manual' | 'treadmill' | 'import';

export interface RunSession {
  id: string;
  scheduledSessionId?: string;
  runType: RunType;
  startedAt: string;
  durationSec: number; // moving time
  distanceKm: number;
  elevationGainM?: number;
  source: RunSource;
  route?: RoutePoint[];
  splits?: Split[];
  rpe?: number;
  notes?: string;
  caloriesEst?: number;
  externalId?: string; // future: dedupe imported activities
  updatedAt: string;
}

export interface RecoveryFeedback {
  id: string;
  date: string;
  energy: number; // 1-5
  soreness: number; // 1-5 (5 = very sore)
  sleep: number; // 1-5
  stress: number; // 1-5
  pain?: { area: string; severity: number }; // 0-10
  notes?: string;
  updatedAt: string;
}

export interface WorkoutTemplate {
  id: string;
  name: string;
  focus?: StrengthFocus;
  exercises: PlannedExercise[];
  updatedAt: string;
}

export type PRKind = 'e1rm' | 'max_weight' | 'run_best';

export interface PersonalRecord {
  key: string; // e.g. "e1rm:bench_press" or "run_best:5"
  kind: PRKind;
  exerciseId?: string;
  distanceKm?: number;
  value: number; // kg for strength, seconds for runs
  achievedAt: string;
  sourceId: string;
}
