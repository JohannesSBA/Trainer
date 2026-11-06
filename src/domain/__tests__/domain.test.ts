import { describe, expect, it } from '@jest/globals';

import { CoachResponseSchema } from '../ai-schemas';
import { computePRs, adherence, weekStreak } from '../analytics';
import { applyChanges, previewProposal, sanitizeProposal } from '../changes';
import { addDays, localDate, startOfWeek, weekday } from '../dates';
import { computeSplits, elevationGainM, trackDistanceKm } from '../gps';
import { baselineWeeklyKm, isHard, reviewPlan, weeklyKmCap, weekRunKm } from '../guardrails';
import { estimate5kPace, riegel } from '../pace';
import { buildWeekPlan } from '../planner';
import { clampTargetWeight, e1rm, recommendLoad } from '../progression';
import { proposeReschedule } from '../reschedule';
import type { RoutePoint, ScheduledSession } from '../types';
import { formatPace, parseClock, roundLoad } from '../units';
import { profile, run, set, workout } from './fixtures';

const MONDAY = '2026-11-02';
const ctx = (over = {}) => ({ profile: profile(), runs: [], workouts: [], recovery: [], date: MONDAY, ...over });

describe('dates', () => {
  it('uses Monday-start weeks', () => {
    expect(weekday(MONDAY)).toBe(0);
    expect(startOfWeek('2026-11-08')).toBe(MONDAY);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('units', () => {
  it('formats pace and parses clocks', () => {
    expect(formatPace(300, 'metric')).toBe('5:00 /km');
    expect(formatPace(300, 'imperial')).toBe('8:03 /mi');
    expect(parseClock('25:30')).toBe(1530);
    expect(parseClock('1:02:03')).toBe(3723);
    expect(roundLoad(61.3, 'metric')).toBe(62.5);
  });
});

describe('progression', () => {
  const planned = { exerciseId: 'bench_press', repsMin: 6, repsMax: 10, targetRpe: 8 };
  it('adds load when every set hits the top of the range', () => {
    const r = recommendLoad(planned, [set(80, 10, 8), set(80, 10, 8), set(80, 10, 8.5)], 'metric');
    expect(r.change).toBe('increase');
    expect(r.weightKg).toBe(82.5);
  });
  it('never increases more than ~5% for a lower-body lift', () => {
    const r = recommendLoad({ ...planned, exerciseId: 'back_squat' }, [set(60, 10), set(60, 10)], 'metric');
    expect(r.weightKg).toBeLessThanOrEqual(60 * 1.05 + 0.01);
  });
  it('holds and chases reps when inside the range', () => {
    const r = recommendLoad(planned, [set(80, 8), set(80, 7), set(80, 7)], 'metric');
    expect(r).toMatchObject({ change: 'hold', weightKg: 80, repsTarget: 9 });
  });
  it('backs off after repeated misses', () => {
    const r = recommendLoad(planned, [set(80, 4), set(80, 5), set(80, 6)], 'metric');
    expect(r.change).toBe('decrease');
    expect(r.weightKg).toBe(75);
  });
  it('clamps aggressive targets', () => {
    expect(clampTargetWeight(120, 100, 'metric')).toBe(105);
    expect(clampTargetWeight(90, 100, 'metric')).toBe(90);
  });
  it('estimates 1RM with Epley', () => {
    expect(e1rm(100, 5)).toBeCloseTo(116.67, 1);
    expect(e1rm(100, 1)).toBe(100);
  });
});

describe('running volume guardrails', () => {
  it('caps weekly increases near 10%', () => {
    expect(weeklyKmCap(30, 'intermediate')).toBe(33);
    expect(weeklyKmCap(5, 'beginner')).toBe(7);
  });
  it('derives the baseline from recent history', () => {
    const runs = [run('2026-10-13', 8), run('2026-10-20', 10), run('2026-10-27', 12)];
    expect(baselineWeeklyKm(runs, profile(), MONDAY)).toBeCloseTo(10);
  });
  it('scales down an over-ambitious week', () => {
    const s = (date: string, km: number): ScheduledSession => ({
      id: date, date, kind: 'run', title: 'Run', status: 'planned', source: 'ai', updatedAt: '',
      run: { runType: 'easy', distanceKm: km, structure: [], purpose: '' },
    });
    const { sessions, warnings } = reviewPlan([s(MONDAY, 15), s('2026-11-04', 15), s('2026-11-07', 20)], ctx());
    expect(weekRunKm(sessions)).toBeLessThanOrEqual(22.05);
    expect(warnings.some((w) => w.code === 'run_volume_clamped')).toBe(true);
  });
});

describe('planner', () => {
  it('builds a full week with one session or rest per day and respects the cap', () => {
    const plan = buildWeekPlan(profile(), MONDAY, ctx());
    const dates = new Set(plan.sessions.map((s) => s.date));
    expect(dates.size).toBe(7);
    expect(weekRunKm(plan.sessions)).toBeLessThanOrEqual(weeklyKmCap(20, 'intermediate') + 0.1);
    expect(plan.sessions.filter((s) => s.kind === 'strength')).toHaveLength(3);
    expect(plan.sessions.filter((s) => s.kind === 'run')).toHaveLength(3);
    expect(plan.sessions.find((s) => s.run?.runType === 'long')?.date).toBe('2026-11-07');
  });
  it('honors avoided exercises and equipment', () => {
    const p = profile({ equipment: ['dumbbell', 'bench'], avoidExerciseIds: ['goblet_squat'] });
    const plan = buildWeekPlan(p, MONDAY, ctx({ profile: p }));
    const ids = plan.sessions.flatMap((s) => s.strength?.exercises.map((e) => e.exerciseId) ?? []);
    expect(ids).not.toContain('goblet_squat');
    expect(ids).not.toContain('bench_press');
    expect(ids.length).toBeGreaterThan(0);
  });
  it('uses history for target loads', () => {
    const p = profile({ split: 'full_body' });
    const ws = [workout('2026-10-30', 'back_squat', [set(100, 10), set(100, 10), set(100, 10)])];
    const plan = buildWeekPlan(p, MONDAY, ctx({ profile: p, workouts: ws }));
    const squat = plan.sessions.flatMap((s) => s.strength?.exercises ?? []).find((e) => e.exerciseId === 'back_squat');
    expect(squat?.targetWeightKg).toBe(105);
  });
  it('deloads every fourth week', () => {
    const plan = buildWeekPlan(profile(), MONDAY, ctx(), { weekIndex: 3 });
    expect(plan.deload).toBe(true);
    expect(weekRunKm(plan.sessions)).toBeLessThan(20);
  });
});

describe('rescheduling', () => {
  const week = buildWeekPlan(profile(), MONDAY, ctx()).sessions;
  it('moves sessions off blocked days without stacking two hard days', () => {
    const thu = '2026-11-05';
    const fri = '2026-11-06';
    const p = proposeReschedule({ sessions: week, fromDate: '2026-11-04', blocked: [thu, fri], includeMissed: false })!;
    expect(p).toBeDefined();
    const applied = applyChanges(week, p.changes).sessions;
    const active = applied.filter((s) => s.status !== 'skipped' && s.kind !== 'rest');
    expect(active.some((s) => s.date === thu || s.date === fri)).toBe(false);
    for (const s of active.filter(isHard)) {
      const sameDay = active.filter((x) => x.date === s.date && isHard(x));
      expect(sameDay).toHaveLength(1);
    }
  });
  it('catches up a missed session', () => {
    const p = proposeReschedule({ sessions: week, fromDate: '2026-11-03' });
    expect(p?.changes.some((c) => c.op === 'move' || c.op === 'skip')).toBe(true);
  });
});

describe('proposals', () => {
  it('validates AI output and drops unknown exercises', () => {
    const raw = {
      reply: 'Here is a lighter session.',
      proposal: {
        title: 'Swap', summary: 's', rationale: [],
        changes: [{ op: 'create', session: { date: MONDAY, kind: 'strength', title: 'Upper', strength: { focus: 'upper', exercises: [
          { exerciseId: 'bench_press', sets: 3, repsMin: 8, repsMax: 6, restSec: 120 },
          { exerciseId: 'made_up_move', sets: 3, repsMin: 8, repsMax: 10, restSec: 90 },
        ] } } }],
      },
    };
    const parsed = CoachResponseSchema.parse(raw);
    const { proposal, warnings } = sanitizeProposal(parsed.proposal!);
    const ex = (proposal.changes[0] as { session: { strength: { exercises: { exerciseId: string; repsMax: number }[] } } }).session.strength.exercises;
    expect(ex.map((e) => e.exerciseId)).toEqual(['bench_press']);
    expect(ex[0].repsMax).toBe(8);
    expect(warnings[0].code).toBe('unknown_exercise');
  });
  it('rejects malformed changes', () => {
    expect(CoachResponseSchema.safeParse({ reply: 'x', proposal: { title: 't', summary: 's', rationale: [], changes: [{ op: 'explode' }] } }).success).toBe(false);
  });
  it('clamps load in a preview', () => {
    const ws = [workout('2026-10-30', 'bench_press', [set(80, 8)])];
    const prev = previewProposal([], {
      title: 't', summary: 's', rationale: [],
      changes: [{ op: 'create', session: { date: MONDAY, kind: 'strength', title: 'Upper', strength: { focus: 'upper', exercises: [{ exerciseId: 'bench_press', sets: 3, repsMin: 5, repsMax: 8, restSec: 120, targetWeightKg: 100 }] } } }],
    }, ctx({ workouts: ws }));
    expect(prev.sessions[0].strength!.exercises[0].targetWeightKg).toBe(85);
    expect(prev.warnings.some((w) => w.code === 'load_clamped')).toBe(true);
  });
  it('refuses to rewrite completed sessions', () => {
    const s: ScheduledSession = { id: 'a', date: MONDAY, kind: 'rest', title: 'x', status: 'completed', source: 'manual', updatedAt: '' };
    const r = applyChanges([s], [{ op: 'skip', sessionId: 'a' }]);
    expect(r.errors).toHaveLength(1);
    expect(r.sessions[0].status).toBe('completed');
  });
});

describe('pace', () => {
  it('predicts with Riegel', () => {
    expect(Math.round(riegel(1500, 5, 10))).toBe(3127);
    expect(estimate5kPace({ raceTimes: [{ distanceKm: 5, seconds: 1500 }], experience: 'beginner' })).toBe(300);
  });
});

describe('gps', () => {
  const track = (n: number, stepDeg = 0.0009, dt = 25000): RoutePoint[] =>
    Array.from({ length: n }, (_, i) => ({ lat: 40 + i * stepDeg, lng: -74, t: i * dt, acc: 5, alt: 10 + (i % 20 < 10 ? i % 20 : 20 - (i % 20)) }));
  it('measures distance and splits', () => {
    const pts = track(25); // 24 × ~100 m ≈ 2.4 km
    expect(trackDistanceKm(pts)).toBeCloseTo(2.4, 1);
    const splits = computeSplits(pts, 'metric');
    expect(splits.slice(0, 2).map((s) => s.distanceKm)).toEqual([1, 1]);
    expect(splits[0].seconds).toBeGreaterThan(40);
  });
  it('rejects inaccurate fixes and jumps', () => {
    const pts = track(5);
    pts.splice(2, 0, { lat: 41, lng: -74, t: 30000, acc: 5 }); // 100 km jump
    pts.push({ lat: 40.0045, lng: -74, t: 130000, acc: 200 });
    expect(trackDistanceKm(pts)).toBeCloseTo(0.4, 1);
  });
  it('credits no distance across signal loss', () => {
    const pts: RoutePoint[] = [{ lat: 40, lng: -74, t: 0 }, { lat: 40.0009, lng: -74, t: 25000 }, { lat: 40.0018, lng: -74, t: 120000 }];
    expect(trackDistanceKm(pts)).toBeCloseTo(0.1, 1);
  });
  it('computes elevation gain with hysteresis', () => {
    expect(elevationGainM(track(41))).toBe(18);
  });
});

describe('analytics', () => {
  it('finds strength and run PRs', () => {
    const ws = [workout('2026-10-01', 'bench_press', [set(80, 5)]), workout('2026-10-08', 'bench_press', [set(85, 3)])];
    const rs = [run('2026-10-02', 5, 330), run('2026-10-09', 5, 300)];
    const prs = computePRs(ws, rs);
    expect(prs.find((p) => p.key === 'max_weight:bench_press')?.value).toBe(85);
    expect(prs.find((p) => p.key === 'run_best:5')?.value).toBe(1500);
  });
  it('computes adherence and streaks', () => {
    const sessions: ScheduledSession[] = [
      { id: '1', date: MONDAY, kind: 'run', title: '', status: 'completed', source: 'manual', updatedAt: '' },
      { id: '2', date: '2026-11-03', kind: 'run', title: '', status: 'skipped', source: 'manual', updatedAt: '' },
      { id: '3', date: '2026-11-04', kind: 'rest', title: '', status: 'planned', source: 'manual', updatedAt: '' },
    ];
    expect(adherence(sessions, MONDAY, '2026-11-08').rate).toBe(0.5);
    expect(weekStreak([], [run('2026-10-27', 5), run(MONDAY, 5)], '2026-11-04')).toBe(2);
  });
});

describe('local dates', () => {
  it('uses the local calendar day, not the UTC day (tests run in America/Chicago)', () => {
    expect(localDate('2026-11-05T01:30:00.000Z')).toBe('2026-11-04');
  });
});
