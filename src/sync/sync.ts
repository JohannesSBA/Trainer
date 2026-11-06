// Outbox-based sync: push queued local changes, then pull rows changed since the
// last pull. Last write wins on updated_at; unsynced local edits are never
// overwritten by a pull. Deletes are soft (deleted_at) so other devices see them.
import { supabase } from '@/lib/supabase';
import { useStore, type OutboxItem, type SyncTable } from '@/state/store';

import * as M from './mappers';

let running: Promise<SyncResult> | null = null;

export interface SyncResult {
  ok: boolean;
  pushed: number;
  pulled: number;
  error?: string;
}

async function uid(): Promise<string | undefined> {
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
  return data.session?.user.id;
}

async function check<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}

const SOFT_DELETE: SyncTable[] = ['scheduled_sessions', 'workout_sessions', 'running_sessions', 'workout_templates'];

async function pushOne(item: OutboxItem, user: string) {
  const sb = supabase!;
  const s = useStore.getState();
  if (item.op === 'delete') {
    if (SOFT_DELETE.includes(item.table)) {
      await check(sb.from(item.table).update({ deleted_at: new Date().toISOString() }).eq('id', item.id));
    } else if (item.table !== 'fitness_profiles') {
      await check(sb.from(item.table).delete().eq('id', item.id));
    }
    return;
  }
  switch (item.table) {
    case 'fitness_profiles':
      if (s.profile) await check(sb.from('fitness_profiles').upsert(M.profileToRow(s.profile, user)));
      return;
    case 'scheduled_sessions': {
      const x = s.sessions.find((v) => v.id === item.id);
      if (x) await check(sb.from('scheduled_sessions').upsert(M.sessionToRow(x, user)));
      return;
    }
    case 'workout_sessions': {
      const w = s.workouts.find((v) => v.id === item.id);
      if (!w || !w.endedAt) return; // in-progress workouts sync when finished
      const rows = M.workoutToRows(w, user);
      await check(sb.from('workout_sessions').upsert(rows.workout));
      // Children are replaced wholesale; cascade removes old sets.
      await check(sb.from('workout_exercises').delete().eq('workout_id', w.id));
      if (rows.exercises.length) await check(sb.from('workout_exercises').insert(rows.exercises));
      if (rows.sets.length) await check(sb.from('exercise_sets').insert(rows.sets));
      return;
    }
    case 'running_sessions': {
      const r = s.runs.find((v) => v.id === item.id);
      if (!r) return;
      const rows = M.runToRows(r, user);
      await check(sb.from('running_sessions').upsert(rows.run));
      if (rows.points.length) {
        await check(sb.from('route_points').delete().eq('run_id', r.id));
        for (let i = 0; i < rows.points.length; i += 500) await check(sb.from('route_points').insert(rows.points.slice(i, i + 500)));
      }
      return;
    }
    case 'recovery_feedback': {
      const r = s.recovery.find((v) => v.id === item.id);
      if (r) await check(sb.from('recovery_feedback').upsert(M.recoveryToRow(r, user), { onConflict: 'user_id,date' }));
      return;
    }
    case 'workout_templates': {
      const t = s.templates.find((v) => v.id === item.id);
      if (t) await check(sb.from('workout_templates').upsert(M.templateToRow(t, user)));
      return;
    }
    case 'exercises': {
      const e = s.customExercises.find((v) => v.id === item.id);
      if (e) await check(sb.from('exercises').upsert(M.exerciseToRow(e, user)));
      return;
    }
    case 'ai_recommendations': {
      const r = s.recommendations.find((v) => v.id === item.id);
      if (r) await check(sb.from('ai_recommendations').upsert(M.recommendationToRow(r, user)));
      return;
    }
    case 'ai_messages': {
      const m = s.messages.find((v) => v.id === item.id);
      if (m && !m.error) {
        await check(
          sb.from('ai_messages').upsert({ id: m.id, user_id: user, role: m.role, content: m.text, recommendation_id: m.recommendationId ?? null, created_at: m.createdAt }),
        );
      }
      return;
    }
  }
}

async function pull(since: string | undefined) {
  const sb = supabase!;
  const after = since ?? '1970-01-01T00:00:00Z';
  const changed = <T,>(table: string) => check<T[]>(sb.from(table).select('*').gt('updated_at', after) as never);

  const [profiles, sessions, workouts, runs, recovery, templates, recs] = await Promise.all([
    changed<Record<string, unknown>>('fitness_profiles'),
    changed<Record<string, unknown>>('scheduled_sessions'),
    changed<Record<string, unknown>>('workout_sessions'),
    changed<Record<string, unknown>>('running_sessions'),
    changed<Record<string, unknown>>('recovery_feedback'),
    changed<Record<string, unknown>>('workout_templates'),
    changed<Record<string, unknown>>('ai_recommendations'),
  ]);
  const custom = since ? [] : await check<Record<string, unknown>[]>(sb.from('exercises').select('*').not('user_id', 'is', null) as never);

  const liveW = workouts.filter((w) => !w.deleted_at);
  const wIds = liveW.map((w) => w.id as string);
  const exRows = wIds.length ? await check<Record<string, unknown>[]>(sb.from('workout_exercises').select('*').in('workout_id', wIds) as never) : [];
  const exIds = exRows.map((e) => e.id as string);
  const setRows: Record<string, unknown>[] = [];
  for (let i = 0; i < exIds.length; i += 200) {
    setRows.push(...(await check<Record<string, unknown>[]>(sb.from('exercise_sets').select('*').in('workout_exercise_id', exIds.slice(i, i + 200)) as never)));
  }
  const liveR = runs.filter((r) => !r.deleted_at);
  const rIds = liveR.map((r) => r.id as string);
  const ptRows = rIds.length ? await check<Record<string, unknown>[]>(sb.from('route_points').select('*').in('run_id', rIds).order('seq') as never) : [];

  const pulledAt = new Date().toISOString();
  const deleted = {
    scheduled_sessions: sessions.filter((x) => x.deleted_at).map((x) => x.id as string),
    workout_sessions: workouts.filter((x) => x.deleted_at).map((x) => x.id as string),
    running_sessions: runs.filter((x) => x.deleted_at).map((x) => x.id as string),
    workout_templates: templates.filter((x) => x.deleted_at).map((x) => x.id as string),
  };
  useStore.getState().mergeRemote(
    {
      profile: profiles[0] ? (profiles[0].data as never) : undefined,
      sessions: sessions.filter((x) => !x.deleted_at).map(M.rowToSession),
      workouts: liveW.map((w) => M.rowsToWorkout(w, exRows, setRows)),
      runs: liveR.map((r) => M.rowsToRun(r, ptRows)),
      recovery: recovery.map(M.rowToRecovery),
      templates: templates.filter((x) => !x.deleted_at).map(M.rowToTemplate),
      customExercises: custom.length ? custom.map(M.rowToExercise) : undefined,
      recommendations: recs.length ? recs.map(M.rowToRecommendation) : undefined,
      ...({ deleted } as object),
    },
    pulledAt,
  );
  return profiles.length + sessions.length + workouts.length + runs.length + recovery.length + templates.length;
}

/** Push then pull. Safe to call often; concurrent calls share one run. */
export function syncNow(): Promise<SyncResult> {
  if (running) return running;
  running = (async (): Promise<SyncResult> => {
    if (!supabase) return { ok: false, pushed: 0, pulled: 0, error: 'Supabase not configured' };
    const user = await uid();
    if (!user) return { ok: false, pushed: 0, pulled: 0, error: 'Not signed in' };
    const items = [...useStore.getState().outbox];
    let pushed = 0;
    try {
      // Parents before children (sessions before workouts/runs that reference them).
      const order: SyncTable[] = ['fitness_profiles', 'exercises', 'scheduled_sessions', 'workout_templates', 'workout_sessions', 'running_sessions', 'recovery_feedback', 'ai_recommendations', 'ai_messages'];
      items.sort((a, b) => order.indexOf(a.table) - order.indexOf(b.table));
      for (const item of items) {
        await pushOne(item, user);
        useStore.getState().ackOutbox([item]);
        pushed++;
      }
      const pulled = await pull(useStore.getState().lastPulledAt);
      useStore.getState().markSynced();
      return { ok: true, pushed, pulled };
    } catch (e) {
      return { ok: false, pushed, pulled: 0, error: e instanceof Error ? e.message : String(e) };
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

/** First sign-in on a device with local data: queue everything for upload. */
export function enqueueAllLocal() {
  const s = useStore.getState();
  const q = s.enqueue;
  if (s.profile) q('fitness_profiles', 'me');
  s.sessions.forEach((x) => q('scheduled_sessions', x.id));
  s.workouts.filter((w) => w.endedAt).forEach((x) => q('workout_sessions', x.id));
  s.runs.forEach((x) => q('running_sessions', x.id));
  s.recovery.forEach((x) => q('recovery_feedback', x.id));
  s.templates.forEach((x) => q('workout_templates', x.id));
  s.customExercises.forEach((x) => q('exercises', x.id));
}
