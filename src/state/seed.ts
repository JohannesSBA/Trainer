// Realistic demo data: four weeks of history produced by the real planner and
// "performed" with sensible variation, plus the current week partly done.
import { addDays, startOfWeek, today } from '@/domain/dates';
import { uuid } from '@/domain/id';
import { buildWeekPlan } from '@/domain/planner';
import { computeSplits } from '@/domain/gps';
import type {
  FitnessProfile,
  RecoveryFeedback,
  RoutePoint,
  RunSession,
  ScheduledSession,
  WorkoutSession,
  WorkoutTemplate,
} from '@/domain/types';
import { roundLoad, estimateRunCalories } from '@/domain/units';

export const DEMO_PROFILE: FitnessProfile = {
  name: 'Johannes',
  age: 25,
  heightCm: 180,
  weightKg: 78,
  experience: 'intermediate',
  activityLevel: 'moderate',
  goals: ['hybrid', 'strength'],
  trainingDaysPerWeek: 6,
  liftDays: [0, 2, 4],
  runDays: [1, 3, 5],
  sessionMinutes: 60,
  equipment: ['barbell', 'dumbbell', 'bench', 'cable', 'machine', 'pullup_bar', 'kettlebell'],
  weeklyRunKm: 18,
  easyPaceSecPerKm: 345,
  raceTimes: [{ distanceKm: 5, seconds: 23 * 60 + 40 }],
  raceGoal: { name: 'Sub-22 5K', distanceKm: 5, targetSeconds: 22 * 60 },
  split: 'auto',
  limitations: '',
  avoidExerciseIds: [],
  units: 'imperial',
};

/** Starting working weights (kg) for the demo athlete. */
const START_KG: Record<string, number> = {
  bench_press: 75, barbell_row: 65, ohp: 45, pull_up: 0, dip: 0, incline_db_press: 26, lat_pulldown: 60, db_row: 30,
  back_squat: 95, deadlift: 125, bulgarian_split_squat: 18, leg_curl: 40, calf_raise: 40, plank: 0, lateral_raise: 9,
  db_curl: 13, face_pull: 20, cable_curl: 20, db_shoulder_press: 22, chest_supported_row: 24, rdl: 85, front_squat: 70,
  hip_thrust: 90, leg_press: 160, triceps_pushdown: 25, hammer_curl: 14, kb_swing: 24, goblet_squat: 28,
};

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Synthesize a plausible loop route around a point for the demo map. */
function synthRoute(km: number, paceSec: number, startMs: number, r: () => number): RoutePoint[] {
  const center = { lat: 32.7767, lng: -96.797 }; // Dallas
  const radiusDeg = (km / (2 * Math.PI)) / 111;
  const n = Math.max(30, Math.round(km * 25));
  const pts: RoutePoint[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const wobble = 1 + 0.08 * Math.sin(a * 5) + (r() - 0.5) * 0.02;
    pts.push({
      lat: center.lat + radiusDeg * wobble * Math.sin(a),
      lng: center.lng + (radiusDeg * wobble * Math.cos(a)) / Math.cos((center.lat * Math.PI) / 180) - radiusDeg,
      alt: 140 + 12 * Math.sin(a * 2) + r() * 2,
      t: startMs + (i / n) * km * paceSec * 1000,
      acc: 5,
    });
  }
  return pts;
}

export function buildDemoData(ref = today()) {
  const r = rng(42);
  const profile = DEMO_PROFILE;
  const thisWeek = startOfWeek(ref);
  const blockStart = addDays(thisWeek, -28);
  const sessions: ScheduledSession[] = [];
  const workouts: WorkoutSession[] = [];
  const runs: RunSession[] = [];
  const recovery: RecoveryFeedback[] = [];
  const weights = { ...START_KG };

  for (let w = 0; w < 6; w++) {
    const ws = addDays(blockStart, w * 7);
    const plan = buildWeekPlan(profile, ws, { profile, runs, workouts, recovery, date: ws }, { weekIndex: w % 4 });
    for (const s of plan.sessions) {
      const past = s.date < ref;
      const isToday = s.date === ref;
      if (!past || isToday) {
        sessions.push(s);
        continue;
      }
      const roll = r();
      if (s.kind === 'rest') {
        sessions.push({ ...s, status: 'completed' });
        continue;
      }
      if (roll < 0.08) {
        sessions.push({ ...s, status: 'skipped' });
        continue;
      }
      const startHour = s.kind === 'run' ? 6.5 : 17.5;
      const start = new Date(`${s.date}T00:00:00`);
      start.setMinutes(Math.round(startHour * 60 + r() * 40));
      if (s.kind === 'strength' && s.strength) {
        const id = uuid();
        let minutes = 0;
        const exercises = s.strength.exercises.map((pe) => {
          const base = pe.targetWeightKg ?? weights[pe.exerciseId] ?? 20;
          const sets = Array.from({ length: pe.sets }, (_, i) => {
            const reps = Math.max(pe.repsMin - 1, Math.min(pe.repsMax, Math.round(pe.repsMin + (pe.repsMax - pe.repsMin) * (0.55 + r() * 0.5) - i * 0.6)));
            minutes += (pe.restSec + 40) / 60;
            return { id: uuid(), weightKg: roundLoad(base, 'imperial'), reps, rpe: Math.round((7 + r() * 2) * 2) / 2, completed: true };
          });
          if (sets.every((x) => x.reps >= pe.repsMax)) weights[pe.exerciseId] = base + (base > 60 ? 5 : 2.5);
          else weights[pe.exerciseId] = base;
          return { id: uuid(), exerciseId: pe.exerciseId, plannedSets: pe.sets, plannedRepsMin: pe.repsMin, plannedRepsMax: pe.repsMax, restSec: pe.restSec, sets };
        });
        const end = new Date(start.getTime() + minutes * 60_000);
        workouts.push({ id, scheduledSessionId: s.id, title: s.title, startedAt: start.toISOString(), endedAt: end.toISOString(), rpe: Math.round(6 + r() * 3), exercises, updatedAt: end.toISOString() });
        sessions.push({ ...s, status: 'completed', completedRef: { type: 'workout', id } });
      } else if (s.kind === 'run' && s.run) {
        const id = uuid();
        const km = Math.round((s.run.distanceKm ?? 5) * (0.95 + r() * 0.1) * 100) / 100;
        const [fast, slow] = [s.run.paceMinSecPerKm ?? 330, s.run.paceMaxSecPerKm ?? 360];
        const pace = fast + (slow - fast) * (0.2 + r() * 0.6) - w * 1.5; // gradual fitness gain
        const gps = r() > 0.25;
        const route = gps ? synthRoute(km, pace, start.getTime(), r) : undefined;
        runs.push({
          id,
          scheduledSessionId: s.id,
          runType: s.run.runType,
          startedAt: start.toISOString(),
          durationSec: Math.round(km * pace),
          distanceKm: km,
          elevationGainM: gps ? Math.round(18 + r() * 30) : undefined,
          source: gps ? 'gps' : 'treadmill',
          route,
          splits: route ? computeSplits(route, profile.units) : undefined,
          rpe: s.run.runType === 'easy' ? 4 + Math.round(r()) : 6 + Math.round(r() * 2),
          caloriesEst: estimateRunCalories(km, profile.weightKg),
          updatedAt: start.toISOString(),
        });
        sessions.push({ ...s, status: 'completed', completedRef: { type: 'run', id } });
      }
    }
  }

  for (let d = 1; d <= 10; d++) {
    if (r() < 0.3) continue;
    const date = addDays(ref, -d);
    recovery.push({
      id: uuid(),
      date,
      energy: 3 + Math.round(r() * 2),
      soreness: 1 + Math.round(r() * 3),
      sleep: 3 + Math.round(r() * 2),
      stress: 1 + Math.round(r() * 3),
      updatedAt: `${date}T08:00:00.000Z`,
    });
  }

  const templates: WorkoutTemplate[] = [
    {
      id: uuid(),
      name: 'Quick Upper (30 min)',
      focus: 'upper',
      exercises: [
        { exerciseId: 'db_bench_press', sets: 3, repsMin: 8, repsMax: 12, restSec: 75 },
        { exerciseId: 'lat_pulldown', sets: 3, repsMin: 8, repsMax: 12, restSec: 75 },
        { exerciseId: 'db_shoulder_press', sets: 2, repsMin: 10, repsMax: 12, restSec: 60 },
        { exerciseId: 'cable_row', sets: 2, repsMin: 10, repsMax: 12, restSec: 60 },
      ],
      updatedAt: new Date().toISOString(),
    },
  ];

  return { profile, blockStart, sessions, workouts: workouts.reverse(), runs: runs.reverse(), recovery, templates };
}
