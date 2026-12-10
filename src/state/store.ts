// Single offline-first store. Every mutation is applied locally first and
// queued in the outbox; the sync engine drains the outbox when signed in.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { Proposal } from '@/domain/proposal';
import { previewProposal, sanitizeProposal, type Recommendation } from '@/domain/changes';
import { addDays, startOfWeek, today } from '@/domain/dates';
import type { Warning } from '@/domain/guardrails';
import { nowIso, uuid } from '@/domain/id';
import { blockWeekIndex, buildWeekPlan } from '@/domain/planner';
import type {
  Exercise,
  FitnessProfile,
  LoggedExercise,
  LoggedSet,
  PlannedExercise,
  RecoveryFeedback,
  RunSession,
  ScheduledSession,
  SessionStatus,
  WorkoutSession,
  WorkoutTemplate,
} from '@/domain/types';
import { lastPerformance, recommendLoad, workingSets } from '@/domain/progression';

export type SyncTable =
  | 'fitness_profiles'
  | 'scheduled_sessions'
  | 'workout_sessions'
  | 'running_sessions'
  | 'recovery_feedback'
  | 'workout_templates'
  | 'exercises'
  | 'plan_suggestions';

export interface OutboxItem {
  table: SyncTable;
  id: string;
  op: 'upsert' | 'delete';
  at: string;
}

export interface NotificationPrefs {
  enabled: boolean;
  dailyWorkout: boolean;
  dailyTime: string; // "07:30"
  runReminder: boolean;
  missedNudge: boolean;
  weeklyReview: boolean;
  planChanges: boolean;
}

interface State {
  onboarded: boolean;
  demo: boolean;
  profile?: FitnessProfile;
  blockStart?: string;
  /** Local date the user started (onboarding or demo start). */
  startedOn?: string;
  sessions: ScheduledSession[];
  workouts: WorkoutSession[];
  runs: RunSession[];
  recovery: RecoveryFeedback[];
  templates: WorkoutTemplate[];
  customExercises: Exercise[];
  recommendations: Recommendation[];
  activeWorkoutId?: string;
  notifications: NotificationPrefs;
  outbox: OutboxItem[];
  lastPulledAt?: string;
  lastSyncedAt?: string;
}

interface Actions {
  // Profile & plan
  completeOnboarding: (p: FitnessProfile) => void;
  updateProfile: (patch: Partial<FitnessProfile>) => void;
  ensurePlannedThrough: (date: string) => void;
  regenerateWeek: (weekStart: string, fromDate?: string) => { warnings: Warning[]; rationale: string[] };
  // Sessions
  moveSession: (id: string, toDate: string) => void;
  setSessionStatus: (id: string, status: SessionStatus) => void;
  updateSession: (id: string, patch: Partial<ScheduledSession>) => void;
  addSession: (s: Omit<ScheduledSession, 'id' | 'updatedAt' | 'status' | 'source'> & Partial<Pick<ScheduledSession, 'source'>>) => string;
  deleteSession: (id: string) => void;
  addRestDay: (date: string) => void;
  // Workouts
  startWorkout: (opts: { scheduledSessionId?: string; templateId?: string; title?: string }) => string;
  updateWorkout: (id: string, fn: (w: WorkoutSession) => WorkoutSession) => void;
  addExerciseToWorkout: (workoutId: string, exerciseId: string) => void;
  swapExercise: (workoutId: string, loggedExerciseId: string, exerciseId: string) => void;
  removeExercise: (workoutId: string, loggedExerciseId: string) => void;
  addSet: (workoutId: string, loggedExerciseId: string) => void;
  updateSet: (workoutId: string, loggedExerciseId: string, setId: string, patch: Partial<LoggedSet>) => void;
  removeSet: (workoutId: string, loggedExerciseId: string, setId: string) => void;
  finishWorkout: (id: string, extra: { rpe?: number; notes?: string }) => void;
  discardWorkout: (id: string) => void;
  deleteWorkout: (id: string) => void;
  saveTemplateFromWorkout: (workoutId: string, name: string) => string;
  deleteTemplate: (id: string) => void;
  addCustomExercise: (e: Omit<Exercise, 'id' | 'custom'>) => string;
  // Runs
  saveRun: (r: Omit<RunSession, 'id' | 'updatedAt'> & { id?: string }) => string;
  updateRun: (id: string, patch: Partial<RunSession>) => void;
  deleteRun: (id: string) => void;
  // Recovery
  saveRecovery: (r: Omit<RecoveryFeedback, 'id' | 'updatedAt'>) => void;
  // Plan suggestions (always previewed and approved by the user)
  addRecommendation: (p: Proposal) => Recommendation;
  approveRecommendation: (id: string, excluded?: number[]) => { errors: string[] };
  rejectRecommendation: (id: string) => void;
  // Settings
  setNotifications: (patch: Partial<NotificationPrefs>) => void;
  // Sync & data
  enqueue: (table: SyncTable, id: string, op?: OutboxItem['op']) => void;
  ackOutbox: (items: OutboxItem[]) => void;
  mergeRemote: (patch: Partial<Pick<State, 'profile' | 'sessions' | 'workouts' | 'runs' | 'recovery' | 'templates' | 'customExercises' | 'recommendations'>>, pulledAt: string) => void;
  markSynced: () => void;
  loadState: (s: Partial<State>) => void;
  resetAll: () => void;
}

export type Store = State & Actions;

const initial: State = {
  onboarded: false,
  demo: false,
  sessions: [],
  workouts: [],
  runs: [],
  recovery: [],
  templates: [],
  customExercises: [],
  recommendations: [],
  notifications: { enabled: false, dailyWorkout: true, dailyTime: '07:30', runReminder: true, missedNudge: false, weeklyReview: true, planChanges: true },
  outbox: [],
};

const sortByDate = (a: ScheduledSession, b: ScheduledSession) => a.date.localeCompare(b.date) || kindOrder(a) - kindOrder(b);
const kindOrder = (s: ScheduledSession) => ({ strength: 0, run: 1, mobility: 2, rest: 3 })[s.kind];

const signature = (x: ScheduledSession) => `${x.kind}:${x.run?.runType ?? x.strength?.focus ?? ''}`;

/**
 * Drop generated sessions that a kept session already covers: the same kind of
 * session on the same day, or one the user moved elsewhere in the week (so a
 * rebuild never schedules a second copy of a session you moved or edited).
 * Rest markers are dropped on days that already have a kept session.
 */
export function dedupeAgainstKept(generated: ScheduledSession[], kept: ScheduledSession[]): ScheduledSession[] {
  const pool = [...generated];
  const keptDays = new Set(kept.map((k) => k.date));
  for (const k of kept) {
    let i = pool.findIndex((g) => g.date === k.date && signature(g) === signature(k));
    if (i < 0 && k.source === 'manual') i = pool.findIndex((g) => signature(g) === signature(k));
    if (i >= 0) pool.splice(i, 1);
  }
  return pool.filter((g) => !(g.kind === 'rest' && keptDays.has(g.date)));
}

/** Guardrail context from current state. */
export function guardCtx(s: State, date = today()) {
  return { profile: s.profile!, runs: s.runs, workouts: s.workouts, recovery: s.recovery, date };
}

function plannedSetsFor(pe: PlannedExercise, workouts: WorkoutSession[], units: FitnessProfile['units']): LoggedSet[] {
  const last = lastPerformance(pe.exerciseId, workouts);
  const rec = recommendLoad(pe, last?.sets, units);
  const weight = pe.targetWeightKg ?? rec.weightKg ?? 0;
  return Array.from({ length: pe.sets }, () => ({ id: uuid(), weightKg: weight, reps: rec.repsTarget, completed: false }));
}

export const useStore = create<Store>()(
  persist(
    (set, get) => {
      const enqueue = (table: SyncTable, id: string, op: OutboxItem['op'] = 'upsert') =>
        set((s) => ({ outbox: [...s.outbox.filter((o) => !(o.table === table && o.id === id)), { table, id, op, at: nowIso() }] }));

      const patchWorkout = (id: string, fn: (w: WorkoutSession) => WorkoutSession) => {
        set((s) => ({ workouts: s.workouts.map((w) => (w.id === id ? { ...fn(w), updatedAt: nowIso() } : w)) }));
        enqueue('workout_sessions', id);
      };
      const patchExercise = (wid: string, leid: string, fn: (e: LoggedExercise) => LoggedExercise) =>
        patchWorkout(wid, (w) => ({ ...w, exercises: w.exercises.map((e) => (e.id === leid ? fn(e) : e)) }));

      const planWeek = (weekStart: string, fromDate?: string) => {
        const s = get();
        if (!s.profile) return { warnings: [], rationale: [] };
        const blockStart = s.blockStart ?? weekStart;
        const result = buildWeekPlan(s.profile, weekStart, guardCtx(s), { weekIndex: blockWeekIndex(blockStart, weekStart) });
        const cutoff = fromDate ?? weekStart;
        // Replace only planned, non-manual sessions on/after cutoff in that week.
        const inWeek = (x: ScheduledSession) => x.date >= weekStart && x.date <= addDays(weekStart, 6);
        const replaceable = (x: ScheduledSession) => inWeek(x) && x.date >= cutoff && x.status === 'planned' && x.source !== 'manual';
        const removed = s.sessions.filter(replaceable);
        const kept = s.sessions.filter((x) => inWeek(x) && !replaceable(x) && x.kind !== 'rest');
        const added = dedupeAgainstKept(result.sessions.filter((x) => x.date >= cutoff), kept);
        set({ sessions: [...s.sessions.filter((x) => !replaceable(x)), ...added].sort(sortByDate), blockStart });
        removed.forEach((x) => enqueue('scheduled_sessions', x.id, 'delete'));
        added.forEach((x) => enqueue('scheduled_sessions', x.id));
        return { warnings: result.warnings, rationale: result.rationale };
      };

      const linkCompletion = (scheduledId: string | undefined, ref: ScheduledSession['completedRef'], status: SessionStatus) => {
        if (!scheduledId) return;
        set((s) => ({ sessions: s.sessions.map((x) => (x.id === scheduledId ? { ...x, status, completedRef: ref, updatedAt: nowIso() } : x)) }));
        enqueue('scheduled_sessions', scheduledId);
      };

      return {
        ...initial,
        enqueue,

        completeOnboarding: (p) => {
          const ws = startOfWeek(today());
          set({ profile: p, onboarded: true, blockStart: get().blockStart ?? ws, startedOn: get().startedOn ?? today() });
          enqueue('fitness_profiles', 'me');
          planWeek(ws, today());
          planWeek(addDays(ws, 7));
        },
        updateProfile: (patch) => {
          set((s) => ({ profile: s.profile ? { ...s.profile, ...patch } : s.profile }));
          enqueue('fitness_profiles', 'me');
        },
        ensurePlannedThrough: (date) => {
          const s = get();
          if (!s.profile) return;
          let ws = startOfWeek(today());
          while (ws <= startOfWeek(date)) {
            const w = ws;
            if (!s.sessions.some((x) => x.date >= w && x.date <= addDays(w, 6))) planWeek(w, w < today() ? today() : w);
            ws = addDays(ws, 7);
          }
        },
        regenerateWeek: (weekStart, fromDate) => planWeek(weekStart, fromDate),

        moveSession: (id, toDate) => {
          set((s) => {
            const moving = s.sessions.find((x) => x.id === id);
            // Drop an auto rest marker on the destination day.
            const sessions = s.sessions
              .filter((x) => !(moving && moving.kind !== 'rest' && x.kind === 'rest' && x.date === toDate && x.source !== 'manual'))
              .map((x) => (x.id === id ? { ...x, date: toDate, source: 'manual' as const, updatedAt: nowIso() } : x));
            return { sessions: sessions.sort(sortByDate) };
          });
          enqueue('scheduled_sessions', id);
        },
        setSessionStatus: (id, status) => {
          set((s) => ({ sessions: s.sessions.map((x) => (x.id === id ? { ...x, status, updatedAt: nowIso() } : x)) }));
          enqueue('scheduled_sessions', id);
        },
        updateSession: (id, patch) => {
          set((s) => ({ sessions: s.sessions.map((x) => (x.id === id ? { ...x, ...patch, updatedAt: nowIso() } : x)).sort(sortByDate) }));
          enqueue('scheduled_sessions', id);
        },
        addSession: (input) => {
          const id = uuid();
          const sess: ScheduledSession = { source: 'manual', ...input, id, status: 'planned', updatedAt: nowIso() };
          set((s) => ({
            sessions: [...s.sessions.filter((x) => !(sess.kind !== 'rest' && x.kind === 'rest' && x.date === sess.date && x.source !== 'manual')), sess].sort(sortByDate),
          }));
          enqueue('scheduled_sessions', id);
          return id;
        },
        deleteSession: (id) => {
          set((s) => ({ sessions: s.sessions.filter((x) => x.id !== id) }));
          enqueue('scheduled_sessions', id, 'delete');
        },
        addRestDay: (date) => {
          const s = get();
          const moved = s.sessions.filter((x) => x.date === date && x.kind !== 'rest' && x.status === 'planned');
          moved.forEach((x) => get().setSessionStatus(x.id, 'skipped'));
          if (!s.sessions.some((x) => x.date === date && x.kind === 'rest')) get().addSession({ date, kind: 'rest', title: 'Rest (personal)' });
        },

        startWorkout: ({ scheduledSessionId, templateId, title }) => {
          const s = get();
          const units = s.profile?.units ?? 'metric';
          const sched = scheduledSessionId ? s.sessions.find((x) => x.id === scheduledSessionId) : undefined;
          const tpl = templateId ? s.templates.find((t) => t.id === templateId) : undefined;
          const planned = sched?.strength?.exercises ?? tpl?.exercises ?? [];
          const id = uuid();
          const w: WorkoutSession = {
            id,
            scheduledSessionId,
            templateId,
            title: title ?? sched?.title ?? tpl?.name ?? 'Workout',
            startedAt: nowIso(),
            exercises: planned.map((pe) => ({
              id: uuid(),
              exerciseId: pe.exerciseId,
              plannedSets: pe.sets,
              plannedRepsMin: pe.repsMin,
              plannedRepsMax: pe.repsMax,
              restSec: pe.restSec,
              planNote: pe.note,
              sets: plannedSetsFor(pe, s.workouts, units),
            })),
            updatedAt: nowIso(),
          };
          set((st) => ({ workouts: [w, ...st.workouts], activeWorkoutId: id }));
          return id;
        },
        updateWorkout: patchWorkout,
        addExerciseToWorkout: (wid, exerciseId) => {
          const s = get();
          const pe: PlannedExercise = { exerciseId, sets: 3, repsMin: 8, repsMax: 12, restSec: 90 };
          patchWorkout(wid, (w) => ({
            ...w,
            exercises: [...w.exercises, { id: uuid(), exerciseId, restSec: 90, plannedSets: 3, plannedRepsMin: 8, plannedRepsMax: 12, sets: plannedSetsFor(pe, s.workouts, s.profile?.units ?? 'metric') }],
          }));
        },
        swapExercise: (wid, leid, exerciseId) => {
          const s = get();
          patchExercise(wid, leid, (e) => {
            const pe: PlannedExercise = { exerciseId, sets: e.plannedSets ?? e.sets.length, repsMin: e.plannedRepsMin ?? 8, repsMax: e.plannedRepsMax ?? 12, restSec: e.restSec };
            const fresh = plannedSetsFor(pe, s.workouts, s.profile?.units ?? 'metric');
            // Keep sets already completed; re-seed the rest for the new movement.
            const keep = e.sets.filter((x) => x.completed);
            return { ...e, exerciseId, sets: keep.length ? [...keep, ...fresh.slice(keep.length)] : fresh };
          });
        },
        removeExercise: (wid, leid) => patchWorkout(wid, (w) => ({ ...w, exercises: w.exercises.filter((e) => e.id !== leid) })),
        addSet: (wid, leid) =>
          patchExercise(wid, leid, (e) => {
            const last = e.sets[e.sets.length - 1];
            return { ...e, sets: [...e.sets, { id: uuid(), weightKg: last?.weightKg ?? 0, reps: last?.reps ?? 8, rpe: last?.rpe, completed: false }] };
          }),
        updateSet: (wid, leid, sid, patch) =>
          patchExercise(wid, leid, (e) => {
            const idx = e.sets.findIndex((x) => x.id === sid);
            const sets = e.sets.map((x) => (x.id === sid ? { ...x, ...patch } : x));
            // Completing a set carries its load forward into later, untouched empty sets.
            if (patch.completed && idx >= 0) {
              const done = sets[idx];
              for (let i = idx + 1; i < sets.length; i++) {
                if (!sets[i].completed && sets[i].weightKg === 0 && done.weightKg > 0) sets[i] = { ...sets[i], weightKg: done.weightKg, reps: sets[i].reps || done.reps };
              }
            }
            return { ...e, sets };
          }),
        removeSet: (wid, leid, sid) => patchExercise(wid, leid, (e) => ({ ...e, sets: e.sets.filter((x) => x.id !== sid) })),
        finishWorkout: (id, extra) => {
          const w = get().workouts.find((x) => x.id === id);
          if (!w) return;
          // Drop untouched sets so history reflects what actually happened.
          const exercises = w.exercises.map((e) => ({ ...e, sets: e.sets.filter((x) => x.completed) })).filter((e) => e.sets.length);
          patchWorkout(id, (x) => ({ ...x, ...extra, exercises, endedAt: nowIso() }));
          set({ activeWorkoutId: undefined });
          const plannedTotal = w.exercises.reduce((a, e) => a + (e.plannedSets ?? e.sets.length), 0);
          const doneTotal = exercises.reduce((a, e) => a + workingSets(e.sets).length, 0);
          linkCompletion(w.scheduledSessionId, { type: 'workout', id }, plannedTotal && doneTotal / plannedTotal < 0.75 ? 'partial' : 'completed');
        },
        discardWorkout: (id) => {
          set((s) => ({ workouts: s.workouts.filter((w) => w.id !== id), activeWorkoutId: s.activeWorkoutId === id ? undefined : s.activeWorkoutId }));
          enqueue('workout_sessions', id, 'delete');
        },
        deleteWorkout: (id) => {
          const w = get().workouts.find((x) => x.id === id);
          set((s) => ({ workouts: s.workouts.filter((x) => x.id !== id) }));
          enqueue('workout_sessions', id, 'delete');
          if (w?.scheduledSessionId) linkCompletion(w.scheduledSessionId, undefined, 'planned');
        },
        saveTemplateFromWorkout: (wid, name) => {
          const w = get().workouts.find((x) => x.id === wid);
          const id = uuid();
          if (!w) return id;
          const tpl: WorkoutTemplate = {
            id,
            name,
            exercises: w.exercises.map((e) => {
              const ws = workingSets(e.sets);
              const reps = ws.map((x) => x.reps);
              return {
                exerciseId: e.exerciseId,
                sets: Math.max(1, e.plannedSets ?? e.sets.length),
                repsMin: e.plannedRepsMin ?? (reps.length ? Math.min(...reps) : 8),
                repsMax: e.plannedRepsMax ?? (reps.length ? Math.max(...reps) : 12),
                restSec: e.restSec,
              };
            }),
            updatedAt: nowIso(),
          };
          set((s) => ({ templates: [tpl, ...s.templates] }));
          enqueue('workout_templates', id);
          return id;
        },
        deleteTemplate: (id) => {
          set((s) => ({ templates: s.templates.filter((t) => t.id !== id) }));
          enqueue('workout_templates', id, 'delete');
        },
        addCustomExercise: (e) => {
          const id = `custom_${uuid().slice(0, 8)}`;
          set((s) => ({ customExercises: [...s.customExercises, { ...e, id, custom: true }] }));
          enqueue('exercises', id);
          return id;
        },

        saveRun: (r) => {
          const id = r.id ?? uuid();
          const run: RunSession = { ...r, id, updatedAt: nowIso() };
          set((s) => ({ runs: [run, ...s.runs.filter((x) => x.id !== id)].sort((a, b) => b.startedAt.localeCompare(a.startedAt)) }));
          enqueue('running_sessions', id);
          if (r.scheduledSessionId) {
            const planned = get().sessions.find((x) => x.id === r.scheduledSessionId)?.run?.distanceKm;
            linkCompletion(r.scheduledSessionId, { type: 'run', id }, planned && r.distanceKm < planned * 0.7 ? 'partial' : 'completed');
          }
          return id;
        },
        updateRun: (id, patch) => {
          set((s) => ({ runs: s.runs.map((x) => (x.id === id ? { ...x, ...patch, updatedAt: nowIso() } : x)) }));
          enqueue('running_sessions', id);
        },
        deleteRun: (id) => {
          const r = get().runs.find((x) => x.id === id);
          set((s) => ({ runs: s.runs.filter((x) => x.id !== id) }));
          enqueue('running_sessions', id, 'delete');
          if (r?.scheduledSessionId) linkCompletion(r.scheduledSessionId, undefined, 'planned');
        },

        saveRecovery: (r) => {
          const existing = get().recovery.find((x) => x.date === r.date);
          const id = existing?.id ?? uuid();
          const rec: RecoveryFeedback = { ...r, id, updatedAt: nowIso() };
          set((s) => ({ recovery: [rec, ...s.recovery.filter((x) => x.id !== id)].sort((a, b) => b.date.localeCompare(a.date)) }));
          enqueue('recovery_feedback', id);
        },

        addRecommendation: (p) => {
          const s = get();
          const { proposal, warnings: w1 } = sanitizeProposal(p, s.customExercises.map((e) => e.id));
          const preview = previewProposal(s.sessions, proposal, guardCtx(s), []);
          const rec: Recommendation = { id: uuid(), createdAt: nowIso(), status: 'pending', proposal, warnings: [...w1, ...preview.warnings] };
          set((st) => ({ recommendations: [rec, ...st.recommendations].slice(0, 100) }));
          enqueue('plan_suggestions', rec.id);
          return rec;
        },
        approveRecommendation: (id, excluded = []) => {
          const s = get();
          const rec = s.recommendations.find((r) => r.id === id);
          if (!rec || rec.status !== 'pending') return { errors: ['This suggestion is no longer pending.'] };
          const before = new Map(s.sessions.map((x) => [x.id, x]));
          const preview = previewProposal(s.sessions, rec.proposal, guardCtx(s), excluded);
          const after = new Map(preview.sessions.map((x) => [x.id, x]));
          set({
            sessions: preview.sessions.sort(sortByDate),
            recommendations: s.recommendations.map((r) => (r.id === id ? { ...r, status: 'approved', excluded } : r)),
          });
          for (const [sid, sess] of after) if (before.get(sid) !== sess) enqueue('scheduled_sessions', sid);
          for (const sid of before.keys()) if (!after.has(sid)) enqueue('scheduled_sessions', sid, 'delete');
          enqueue('plan_suggestions', id);
          return { errors: preview.errors };
        },
        rejectRecommendation: (id) => {
          set((s) => ({ recommendations: s.recommendations.map((r) => (r.id === id ? { ...r, status: 'rejected' } : r)) }));
          enqueue('plan_suggestions', id);
        },

        setNotifications: (patch) => set((s) => ({ notifications: { ...s.notifications, ...patch } })),

        ackOutbox: (items) =>
          set((s) => ({ outbox: s.outbox.filter((o) => !items.some((i) => i.table === o.table && i.id === o.id && i.at === o.at)) })),
        mergeRemote: (patch, pulledAt) =>
          set((s) => {
            const pending = new Set(s.outbox.map((o) => `${o.table}:${o.id}`));
            const merge = <T extends { id: string; updatedAt: string }>(local: T[], remote: T[] | undefined, table: SyncTable, deletedIds: string[] = []) => {
              if (!remote && !deletedIds.length) return local;
              const map = new Map(local.map((x) => [x.id, x]));
              for (const r of remote ?? []) {
                const l = map.get(r.id);
                if (pending.has(`${table}:${r.id}`) && l) continue; // local unsynced edit wins
                if (!l || r.updatedAt > l.updatedAt) map.set(r.id, r);
              }
              for (const id of deletedIds) if (!pending.has(`${table}:${id}`)) map.delete(id);
              return [...map.values()];
            };
            const del = (patch as { deleted?: Partial<Record<SyncTable, string[]>> }).deleted ?? {};
            return {
              profile: patch.profile && !pending.has('fitness_profiles:me') ? patch.profile : s.profile,
              onboarded: s.onboarded || !!patch.profile,
              sessions: merge(s.sessions, patch.sessions, 'scheduled_sessions', del.scheduled_sessions).sort(sortByDate),
              workouts: merge(s.workouts, patch.workouts, 'workout_sessions', del.workout_sessions).sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
              runs: merge(s.runs, patch.runs, 'running_sessions', del.running_sessions).sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
              recovery: merge(s.recovery, patch.recovery, 'recovery_feedback'),
              templates: merge(s.templates, patch.templates, 'workout_templates', del.workout_templates),
              customExercises: patch.customExercises
                ? [...s.customExercises.filter((c) => !patch.customExercises!.some((r) => r.id === c.id)), ...patch.customExercises]
                : s.customExercises,
              recommendations: patch.recommendations
                ? [
                    ...s.recommendations.filter((l) => pending.has(`plan_suggestions:${l.id}`) || !patch.recommendations!.some((r) => r.id === l.id)),
                    ...patch.recommendations.filter((r) => !pending.has(`plan_suggestions:${r.id}`) || !s.recommendations.some((l) => l.id === r.id)),
                  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                : s.recommendations,
              lastPulledAt: pulledAt,
            };
          }),
        markSynced: () => set({ lastSyncedAt: nowIso() }),
        loadState: (st) => set(st),
        resetAll: () => set({ ...initial }),
      };
    },
    {
      name: 'trainer-store-v1',
      version: 2,
      storage: createJSONStorage(() => AsyncStorage),
      // v2 removed the AI coach: drop its persisted fields and AI-only outbox entries.
      migrate: (persisted, version) => {
        const st = (persisted ?? {}) as Record<string, unknown>;
        if (version < 2) {
          delete st.messages;
          delete st.ai;
          delete st.aiUsage;
          delete st.reviews;
          const outbox = (st.outbox as OutboxItem[] | undefined) ?? [];
          st.outbox = outbox
            .filter((o) => (o.table as string) !== 'ai_messages')
            .map((o) => ((o.table as string) === 'ai_recommendations' ? { ...o, table: 'plan_suggestions' as SyncTable } : o));
          st.recommendations = ((st.recommendations as Recommendation[] | undefined) ?? []).map(({ source: _s, conversationId: _c, ...r }: Recommendation & { source?: string; conversationId?: string }) => r);
        }
        return st as unknown as Store;
      },
      partialize: (s) => {
        // Functions are not persisted; everything else is.
        const out: Partial<State> = {};
        for (const [k, v] of Object.entries(s)) if (typeof v !== 'function') (out as Record<string, unknown>)[k] = v;
        return out as State;
      },
    },
  ),
);

/** True once AsyncStorage has rehydrated. */
export function useHydrated() {
  return useStore.persist.hasHydrated();
}

export const selectActiveWorkout = (s: Store) => (s.activeWorkoutId ? s.workouts.find((w) => w.id === s.activeWorkoutId) : undefined);
