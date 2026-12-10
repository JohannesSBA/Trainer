import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { addDays, startOfWeek, today } from '@/domain/dates';
import { proposeReschedule } from '@/domain/reschedule';
import { DEFAULT_DRAFT } from '@/features/profile-form';

import { buildDemoData } from '../seed';
import { useStore } from '../store';

// Hoisted above the imports by babel-jest.
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const st = () => useStore.getState();

beforeEach(() => {
  st().resetAll();
});

describe('store', () => {
  it('onboarding builds this week and next, and queues sync', () => {
    st().completeOnboarding({ ...DEFAULT_DRAFT, name: 'T' });
    const ws = startOfWeek(today());
    const next = addDays(ws, 7);
    expect(st().onboarded).toBe(true);
    expect(st().sessions.some((s) => s.date >= next)).toBe(true);
    expect(st().sessions.every((s) => s.date >= today())).toBe(true);
    expect(st().outbox.some((o) => o.table === 'fitness_profiles')).toBe(true);
  });

  it('logs a planned workout and links completion to the session', () => {
    st().completeOnboarding({ ...DEFAULT_DRAFT, name: 'T', liftDays: [0, 1, 2, 3, 4, 5, 6], runDays: [] });
    const sess = st().sessions.find((s) => s.kind === 'strength')!;
    const wid = st().startWorkout({ scheduledSessionId: sess.id });
    const w = st().workouts.find((x) => x.id === wid)!;
    expect(w.exercises.length).toBe(sess.strength!.exercises.length);
    // Complete every set of every exercise.
    for (const e of w.exercises) for (const set of e.sets) st().updateSet(wid, e.id, set.id, { weightKg: 50, reps: 8, completed: true });
    st().finishWorkout(wid, { rpe: 8 });
    const done = st().workouts.find((x) => x.id === wid)!;
    expect(done.endedAt).toBeDefined();
    expect(st().sessions.find((s) => s.id === sess.id)!.status).toBe('completed');
    expect(st().activeWorkoutId).toBeUndefined();
  });

  it('marks partial completion and drops unchecked sets', () => {
    st().completeOnboarding({ ...DEFAULT_DRAFT, name: 'T', liftDays: [0, 1, 2, 3, 4, 5, 6], runDays: [] });
    const sess = st().sessions.find((s) => s.kind === 'strength')!;
    const wid = st().startWorkout({ scheduledSessionId: sess.id });
    const e = st().workouts.find((x) => x.id === wid)!.exercises[0];
    st().updateSet(wid, e.id, e.sets[0].id, { weightKg: 60, reps: 5, completed: true });
    st().finishWorkout(wid, {});
    const done = st().workouts.find((x) => x.id === wid)!;
    expect(done.exercises).toHaveLength(1);
    expect(done.exercises[0].sets).toHaveLength(1);
    expect(st().sessions.find((s) => s.id === sess.id)!.status).toBe('partial');
  });

  it('carries a completed set weight into later empty sets', () => {
    st().completeOnboarding({ ...DEFAULT_DRAFT, name: 'T' });
    const wid = st().startWorkout({ title: 'x' });
    st().addExerciseToWorkout(wid, 'bench_press');
    const e = st().workouts.find((x) => x.id === wid)!.exercises[0];
    st().updateSet(wid, e.id, e.sets[0].id, { weightKg: 80, reps: 8, completed: true });
    const after = st().workouts.find((x) => x.id === wid)!.exercises[0];
    expect(after.sets.map((s) => s.weightKg)).toEqual([80, 80, 80]);
  });

  it('applies an approved recommendation only with the included changes', () => {
    const demo = buildDemoData();
    st().loadState({ ...demo, onboarded: true });
    const future = st().sessions.filter((s) => s.date > today() && s.kind !== 'rest' && s.status === 'planned');
    const blocked = [...new Set(future.map((s) => s.date))].slice(0, 2);
    const p = proposeReschedule({ sessions: st().sessions, fromDate: today(), blocked, includeMissed: false });
    if (!p) return; // no sessions this week to move (e.g. run on a Sunday)
    const rec = st().addRecommendation(p);
    const res = st().approveRecommendation(rec.id, [0]);
    expect(res.errors).toEqual([]);
    expect(st().recommendations.find((r) => r.id === rec.id)!.status).toBe('approved');
    const firstChange = p.changes[0];
    if ('sessionId' in firstChange) {
      // Excluded change: session untouched.
      const s = st().sessions.find((x) => x.id === firstChange.sessionId)!;
      expect(blocked).toContain(s.date);
    }
    expect(st().approveRecommendation(rec.id).errors.length).toBe(1); // cannot approve twice
  });

  it('merges remote rows without clobbering unsynced local edits', () => {
    st().completeOnboarding({ ...DEFAULT_DRAFT, name: 'T' });
    const s = st().sessions[0];
    st().updateSession(s.id, { title: 'Local edit' });
    st().mergeRemote({ sessions: [{ ...s, title: 'Remote', updatedAt: '2999-01-01T00:00:00Z' }] }, new Date().toISOString());
    expect(st().sessions.find((x) => x.id === s.id)!.title).toBe('Local edit');
    st().ackOutbox(st().outbox);
    st().mergeRemote({ sessions: [{ ...s, title: 'Remote', updatedAt: '2999-01-01T00:00:00Z' }] }, new Date().toISOString());
    expect(st().sessions.find((x) => x.id === s.id)!.title).toBe('Remote');
  });

  it('regenerating keeps a moved session and does not duplicate it', () => {
    st().completeOnboarding({ ...DEFAULT_DRAFT, name: 'T', liftDays: [0, 2, 4], runDays: [1, 3, 5] });
    const next = addDays(startOfWeek(today()), 7);
    const run = st().sessions.find((s) => s.kind === 'run' && s.date >= next && s.run?.runType !== 'long')!;
    const target = addDays(run.date, 1);
    st().moveSession(run.id, target);
    st().regenerateWeek(next);
    const same = st().sessions.filter((s) => s.date >= next && s.date <= addDays(next, 6) && s.kind === 'run' && s.run?.runType === run.run?.runType);
    expect(same).toHaveLength(1);
    expect(same[0].id).toBe(run.id);
    expect(same[0].date).toBe(target);
  });

  it('migrates v1 state that still has AI coach fields', async () => {
    const migrate = (useStore.persist.getOptions().migrate)!;
    const out = (await migrate({ messages: [{}], ai: {}, aiUsage: [], reviews: [], outbox: [{ table: 'ai_messages', id: 'm', op: 'upsert', at: '' }, { table: 'ai_recommendations', id: 'r', op: 'upsert', at: '' }], recommendations: [{ id: 'r', source: 'ai', status: 'pending', proposal: {}, warnings: [], createdAt: '' }] }, 1)) as unknown as Record<string, unknown>;
    expect(out.messages).toBeUndefined();
    expect(out.ai).toBeUndefined();
    expect(out.outbox).toEqual([{ table: 'plan_suggestions', id: 'r', op: 'upsert', at: '' }]);
    expect((out.recommendations as Record<string, unknown>[])[0].source).toBeUndefined();
  });

  it('demo data is internally consistent', () => {
    const d = buildDemoData();
    const ids = new Set(d.workouts.map((w) => w.id));
    for (const s of d.sessions.filter((x) => x.completedRef?.type === 'workout')) expect(ids.has(s.completedRef!.id)).toBe(true);
    expect(d.runs.length).toBeGreaterThan(5);
    expect(d.workouts.length).toBeGreaterThan(5);
  });
});
