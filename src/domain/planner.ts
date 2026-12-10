// Weekly planner. Produces one week of sessions from the profile, recent
// history, reported pain and the explicit guardrails.
import { diffDays, weekDates, WEEKDAY_LONG } from './dates';
import { EXERCISES, isAvailable } from './exercises';
import { baselineWeeklyKm, reviewPlan, weeklyKmCap, type GuardrailContext, type Warning } from './guardrails';
import { uuid, nowIso } from './id';
import { estimate5kPace, paceZone } from './pace';
import { adaptPlanForPain } from './pain';
import { lastPerformance, recommendLoad } from './progression';
import { formatDistance } from './units';
import type {
  Exercise,
  FitnessProfile,
  PlannedExercise,
  RunPrescription,
  RunType,
  ScheduledSession,
  StrengthFocus,
  Weekday,
} from './types';

type Pattern = Exercise['pattern'];
type Slot = { patterns: Pattern[]; primary?: Exercise['primary'][]; compound: boolean };

const SLOTS: Record<StrengthFocus, Slot[]> = {
  upper: [
    { patterns: ['horizontal_push'], compound: true },
    { patterns: ['vertical_pull', 'horizontal_pull'], compound: true },
    { patterns: ['vertical_push'], compound: true },
    { patterns: ['horizontal_pull'], compound: true },
    { patterns: ['isolation'], primary: ['shoulders'], compound: false },
    { patterns: ['isolation'], primary: ['biceps'], compound: false },
    { patterns: ['isolation'], primary: ['triceps'], compound: false },
  ],
  lower: [
    { patterns: ['squat'], compound: true },
    { patterns: ['hinge'], compound: true },
    { patterns: ['lunge'], compound: true },
    { patterns: ['isolation'], primary: ['hamstrings'], compound: false },
    { patterns: ['isolation'], primary: ['calves'], compound: false },
    { patterns: ['core'], compound: false },
  ],
  full: [
    { patterns: ['squat'], compound: true },
    { patterns: ['horizontal_push'], compound: true },
    { patterns: ['vertical_pull', 'horizontal_pull'], compound: true },
    { patterns: ['hinge'], compound: true },
    { patterns: ['vertical_push'], compound: true },
    { patterns: ['core', 'carry'], compound: false },
  ],
  push: [
    { patterns: ['horizontal_push'], compound: true },
    { patterns: ['vertical_push'], compound: true },
    { patterns: ['horizontal_push'], compound: true },
    { patterns: ['isolation'], primary: ['shoulders'], compound: false },
    { patterns: ['isolation'], primary: ['triceps'], compound: false },
    { patterns: ['isolation'], primary: ['chest'], compound: false },
  ],
  pull: [
    { patterns: ['vertical_pull'], compound: true },
    { patterns: ['horizontal_pull'], compound: true },
    { patterns: ['horizontal_pull'], compound: true },
    { patterns: ['isolation'], primary: ['shoulders'], compound: false },
    { patterns: ['isolation'], primary: ['biceps'], compound: false },
    { patterns: ['core'], compound: false },
  ],
  legs: [
    { patterns: ['squat'], compound: true },
    { patterns: ['hinge'], compound: true },
    { patterns: ['squat', 'lunge'], compound: true },
    { patterns: ['isolation'], primary: ['quads'], compound: false },
    { patterns: ['isolation'], primary: ['hamstrings'], compound: false },
    { patterns: ['isolation'], primary: ['calves'], compound: false },
  ],
};

export const FOCUS_TITLE: Record<StrengthFocus, string> = {
  upper: 'Upper Body',
  lower: 'Lower Body',
  full: 'Full Body',
  push: 'Push',
  pull: 'Pull',
  legs: 'Legs',
};

export const RUN_TITLE: Record<RunType, string> = {
  easy: 'Easy Run',
  recovery: 'Recovery Run',
  long: 'Long Run',
  tempo: 'Tempo Run',
  intervals: 'Intervals',
  hills: 'Hill Repeats',
  race: 'Race-Pace Session',
};

function prescriptionFor(profile: FitnessProfile, compound: boolean, deload: boolean) {
  const g = profile.goals[0] ?? 'general';
  let sets = 3;
  let repsMin = 8;
  let repsMax = 12;
  let rpe = 8;
  let rest = compound ? 150 : 75;
  if (g === 'strength') {
    sets = compound ? 4 : 3;
    [repsMin, repsMax] = compound ? [3, 6] : [8, 12];
    rest = compound ? 180 : 90;
  } else if (g === 'muscle') {
    sets = compound ? 4 : 3;
    [repsMin, repsMax] = compound ? [6, 10] : [10, 15];
  } else if (g === 'endurance' || g === 'hybrid') {
    [repsMin, repsMax] = compound ? [5, 8] : [10, 15];
    rest = compound ? 150 : 60;
  } else if (g === 'weight_loss') {
    [repsMin, repsMax] = compound ? [8, 12] : [12, 15];
    rest = compound ? 90 : 60;
  }
  if (profile.experience === 'beginner') sets = Math.min(sets, 3);
  if (deload) {
    sets = Math.max(2, sets - 1);
    rpe = 6.5;
  }
  return { sets, repsMin, repsMax, targetRpe: rpe, restSec: rest };
}

/** Pick exercises for a focus, honoring equipment, exclusions and session length. */
export function buildStrength(
  focus: StrengthFocus,
  profile: FitnessProfile,
  ctx: Pick<GuardrailContext, 'workouts'>,
  opts: { deload?: boolean; minutes?: number; variant?: number } = {},
): PlannedExercise[] {
  const minutes = opts.minutes ?? profile.sessionMinutes;
  const maxExercises = Math.max(3, Math.min(SLOTS[focus].length, Math.floor(minutes / 9)));
  const avoid = new Set(profile.avoidExerciseIds);
  const used = new Set<string>();
  const out: PlannedExercise[] = [];
  for (const slot of SLOTS[focus]) {
    if (out.length >= maxExercises) break;
    const candidates = EXERCISES.filter(
      (e) =>
        slot.patterns.includes(e.pattern) &&
        (!slot.primary || slot.primary.includes(e.primary)) &&
        e.compound === slot.compound &&
        isAvailable(e, profile.equipment) &&
        !avoid.has(e.id) &&
        !used.has(e.id),
    );
    if (!candidates.length) continue;
    // Prefer exercises with history; variant rotates choices between sessions of the same focus.
    const withHistory = candidates.filter((c) => lastPerformance(c.id, ctx.workouts));
    const pool = withHistory.length ? withHistory : candidates;
    const pick = pool[(opts.variant ?? 0) % pool.length];
    used.add(pick.id);
    const p = prescriptionFor(profile, pick.compound, !!opts.deload);
    const last = lastPerformance(pick.id, ctx.workouts);
    const rec = recommendLoad({ exerciseId: pick.id, ...p }, last?.sets, profile.units);
    out.push({
      exerciseId: pick.id,
      ...p,
      targetWeightKg: rec.weightKg && rec.weightKg > 0 ? (opts.deload ? Math.round(rec.weightKg * 0.85 * 2) / 2 : rec.weightKg) : undefined,
      note: opts.deload ? 'Deload: leave 3–4 reps in reserve.' : rec.change !== 'new' ? rec.reason : undefined,
    });
  }
  return out;
}

export function buildRun(type: RunType, distanceKm: number, profile: FitnessProfile): RunPrescription {
  const p5 = estimate5kPace(profile);
  const [fast, slow] = paceZone(p5, type);
  const d = Math.max(2, Math.round(distanceKm * 10) / 10);
  const easy = paceZone(p5, 'easy');
  // Distances in instructions follow the user's units (e.g. "0.9 mi easy").
  const u = (km: number) => formatDistance(km, profile.units, 1);
  const base: RunPrescription = { runType: type, distanceKm: d, paceMinSecPerKm: fast, paceMaxSecPerKm: slow, structure: [], purpose: '' };
  switch (type) {
    case 'easy':
      return { ...base, structure: [`${u(d)} continuous at conversational effort`], purpose: 'Build aerobic base with low fatigue.' };
    case 'recovery':
      return { ...base, structure: [`${u(d)} very relaxed`], purpose: 'Promote blood flow and recovery without adding stress.' };
    case 'long':
      return {
        ...base,
        structure: [`${u(d)} steady, the final 10% may drift toward the faster end`],
        purpose: 'Extend endurance and durability; the cornerstone of the week.',
      };
    case 'tempo': {
      const core = Math.max(1.5, Math.round((d - 3) * 10) / 10);
      return {
        ...base,
        warmup: `${u(1.5)} easy + 4 × 20 s strides`,
        cooldown: `${u(1.5)} easy`,
        structure: [`${u(core)} at tempo (comfortably hard, ~RPE 7)`],
        purpose: 'Raise lactate threshold so faster paces feel sustainable.',
      };
    }
    case 'intervals': {
      const reps = Math.max(4, Math.min(8, Math.round(d - 3)));
      return {
        ...base,
        warmup: `${u(2)} easy + drills`,
        cooldown: `${u(1.5)} easy`,
        structure: [`${reps} × 800 m at 5K effort`, `400 m easy jog between (≈ ${Math.round(easy[1] * 0.4 / 60)} min)`],
        purpose: 'Improve VO₂max and running economy at speed.',
      };
    }
    case 'hills':
      return {
        ...base,
        warmup: `${u(2)} easy`,
        cooldown: `${u(1.5)} easy`,
        structure: ['6–8 × 60 s uphill at hard effort', 'Walk/jog down to recover'],
        purpose: 'Build strength and power with lower impact than flat speed work.',
      };
    case 'race':
      return {
        ...base,
        warmup: `${u(2)} easy + strides`,
        cooldown: `${u(1.5)} easy`,
        structure: [`3 × ${u(Math.max(1, (d - 3.5) / 3))} at goal race pace`, '2 min easy between'],
        purpose: 'Rehearse goal pace and race rhythm.',
      };
  }
}

function autoDays(n: number): Weekday[] {
  const presets: Record<number, Weekday[]> = {
    1: [2], 2: [1, 4], 3: [0, 2, 4], 4: [0, 1, 3, 5], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5], 7: [0, 1, 2, 3, 4, 5, 6],
  };
  return presets[Math.max(1, Math.min(7, n))] ?? [0, 2, 4];
}

export function resolveSplit(profile: FitnessProfile, liftDays: number): StrengthFocus[] {
  const split = profile.split === 'auto'
    ? liftDays <= 2 ? 'full_body' : liftDays === 3 ? (profile.runDays.length >= 2 ? 'upper_lower' : 'full_body') : liftDays === 4 ? 'upper_lower' : 'ppl'
    : profile.split;
  const seq: StrengthFocus[] = split === 'full_body' ? ['full'] : split === 'upper_lower' ? ['upper', 'lower'] : ['push', 'pull', 'legs'];
  return Array.from({ length: liftDays }, (_, i) => seq[i % seq.length]);
}

/** Choose run types for N runs per week, considering goals and experience. */
export function runTypesFor(n: number, profile: FitnessProfile, deload: boolean): RunType[] {
  if (n <= 0) return [];
  const raceFocus = !!profile.raceGoal;
  const beginner = profile.experience === 'beginner';
  if (n === 1) return ['easy'];
  if (n === 2) return beginner || deload ? ['easy', 'long'] : ['tempo', 'long'];
  const quality: RunType = deload ? 'easy' : raceFocus && profile.raceGoal!.distanceKm <= 10 ? 'intervals' : 'tempo';
  if (n === 3) return beginner ? ['easy', 'easy', 'long'] : ['easy', quality, 'long'];
  const extra: RunType[] = Array.from({ length: n - 3 }, (_, i) => (i === 0 && !beginner && !deload ? (quality === 'tempo' ? 'intervals' : 'tempo') : 'easy'));
  return ['easy', quality, 'long', ...extra];
}

export interface WeekPlanResult {
  sessions: ScheduledSession[];
  warnings: Warning[];
  targetKm: number;
  deload: boolean;
  rationale: string[];
}

/**
 * Build a week. `weekIndex` (0-based within the block) triggers a deload every
 * fourth week. History drives target loads and run volume.
 */
export function buildWeekPlan(
  profile: FitnessProfile,
  weekStart: string,
  ctx: GuardrailContext,
  opts: { weekIndex?: number } = {},
): WeekPlanResult {
  const deload = (opts.weekIndex ?? 0) % 4 === 3;
  const rationale: string[] = [];
  const fmtDist = (km: number) => formatDistance(km, profile.units, 1);
  const dates = weekDates(weekStart);

  let liftDays = profile.liftDays.length ? [...profile.liftDays] : [];
  let runDays = profile.runDays.length ? [...profile.runDays] : [];
  const runs = profile.goals.some((g) => ['endurance', 'hybrid', 'weight_loss', 'general'].includes(g)) || profile.weeklyRunKm > 0;
  if (!liftDays.length && !runDays.length) {
    const days = autoDays(profile.trainingDaysPerWeek);
    if (runs && profile.goals.some((g) => g === 'endurance')) {
      runDays = days;
      liftDays = days.filter((_, i) => i % 2 === 1).slice(0, 2);
    } else if (runs) {
      liftDays = days.filter((_, i) => i % 2 === 0);
      runDays = days.filter((_, i) => i % 2 === 1);
    } else {
      liftDays = days;
    }
  }

  // Run volume: progress gently from baseline, capped, with periodic deload.
  const baseline = baselineWeeklyKm(ctx.runs, profile, ctx.date);
  const cap = weeklyKmCap(baseline, profile.experience);
  let targetKm = runDays.length ? Math.min(cap, Math.max(baseline * 1.05, runDays.length * 3)) : 0;
  if (deload) targetKm = Math.round(baseline * 0.75 * 10) / 10;
  targetKm = Math.min(targetKm, cap);
  if (runDays.length) {
    rationale.push(
      deload
        ? `Deload week: running drops to ~${fmtDist(targetKm)} (75% of your ${fmtDist(baseline)} base) and lifting volume is reduced.`
        : `Running target ${fmtDist(targetKm)} — about 5% above your recent ${fmtDist(baseline)} base, under the ${fmtDist(cap)} cap.`,
    );
  }

  // Assign run types and strength focus jointly. The long run goes on the
  // latest weekend run day; quality runs and leg days are arranged by a small
  // exhaustive search that minimises interference between them.
  const types = runTypesFor(runDays.length, profile, deload);
  const sortedRunDays = [...runDays].sort((a, b) => a - b);
  const longDay = [...sortedRunDays].sort((a, b) => Number(b >= 5) - Number(a >= 5) || b - a)[0];
  const remainingDays = sortedRunDays.filter((d) => d !== longDay);
  const hasLong = types.includes('long');
  const qualityTypes = types.filter((t) => t !== 'long' && t !== 'easy');
  const focusSeq = resolveSplit(profile, liftDays.length);
  const sortedLift = [...liftDays].sort((a, b) => a - b);

  const choose = <T,>(arr: T[], k: number): T[][] =>
    k === 0 ? [[]] : arr.flatMap((x, i) => choose(arr.slice(i + 1), k - 1).map((rest) => [x, ...rest]));
  const qualityDayOptions = choose(remainingDays, Math.min(qualityTypes.length, remainingDays.length));
  const isHardType = (t?: RunType) => !!t && t !== 'easy' && t !== 'recovery';
  const legsFocus = (f?: StrengthFocus) => !!f && ['lower', 'legs', 'full'].includes(f);

  let best: { runs: Map<Weekday, RunType>; order: StrengthFocus[]; score: number } | undefined;
  for (const qDays of qualityDayOptions) {
    const runs = new Map<Weekday, RunType>();
    if (longDay !== undefined) runs.set(longDay, hasLong ? 'long' : types[0]);
    qDays.forEach((d, i) => runs.set(d, qualityTypes[i]));
    remainingDays.filter((d) => !runs.has(d)).forEach((d) => runs.set(d, 'easy'));
    for (let r = 0; r < Math.max(1, focusSeq.length); r++) {
      const order = focusSeq.map((_, i) => focusSeq[(i + r) % focusSeq.length]);
      const lift = new Map<Weekday, StrengthFocus>(sortedLift.map((d, i) => [d, order[i]]));
      let score = 0;
      for (let d = 0; d < 7; d++) {
        const wd = d as Weekday;
        const nx = ((d + 1) % 7) as Weekday;
        if (legsFocus(lift.get(wd)) && isHardType(runs.get(nx))) score += 3; // tired legs into a hard run
        if (isHardType(runs.get(wd)) && legsFocus(lift.get(nx))) score += 1; // hard run then legs
        if (isHardType(runs.get(wd)) && isHardType(runs.get(nx))) score += 3; // two hard runs in a row
        if (legsFocus(lift.get(wd)) && isHardType(runs.get(wd))) score += 1; // same-day double
      }
      if (!best || score < best.score) best = { runs, order, score };
    }
  }
  const runAssign = best?.runs ?? new Map<Weekday, RunType>();
  const bestOrder = best?.order ?? focusSeq;

  // Distances by relative weight; the long run is always the longest.
  const weight: Record<RunType, number> = { long: 1.35, tempo: 1, intervals: 0.95, hills: 0.85, race: 1, easy: 0.9, recovery: 0.6 };
  const totalWeight = [...runAssign.values()].reduce((a, t) => a + weight[t], 0) || 1;

  const sessions: ScheduledSession[] = [];
  const focusCount: Partial<Record<StrengthFocus, number>> = {};
  for (let wd = 0 as Weekday; wd < 7; wd = (wd + 1) as Weekday) {
    const date = dates[wd];
    const li = sortedLift.indexOf(wd);
    if (li >= 0) {
      const focus = bestOrder[li];
      const variant = focusCount[focus] ?? 0;
      focusCount[focus] = variant + 1;
      const exercises = buildStrength(focus, profile, ctx, { deload, variant });
      sessions.push({
        id: uuid(),
        date,
        kind: 'strength',
        title: `${FOCUS_TITLE[focus]}${deload ? ' (Deload)' : ''}`,
        strength: { focus, exercises },
        status: 'planned',
        source: 'deterministic',
        estMinutes: Math.round(exercises.reduce((a, e) => a + e.sets * (e.restSec + 45), 0) / 60),
        updatedAt: nowIso(),
      });
    }
    const rt = runAssign.get(wd);
    if (rt) {
      const km = (targetKm * weight[rt]) / totalWeight;
      const run = buildRun(rt, km, profile);
      sessions.push({
        id: uuid(),
        date,
        kind: 'run',
        title: RUN_TITLE[rt],
        run,
        status: 'planned',
        source: 'deterministic',
        estMinutes: Math.round(((run.distanceKm ?? 0) * ((run.paceMinSecPerKm! + run.paceMaxSecPerKm!) / 2)) / 60),
        updatedAt: nowIso(),
      });
    }
    if (li < 0 && !rt) {
      sessions.push({ id: uuid(), date, kind: 'rest', title: 'Rest', status: 'planned', source: 'deterministic', updatedAt: nowIso() });
    }
  }

  if (liftDays.length) rationale.push(`${focusSeq.length} lifting days using a ${[...new Set(focusSeq)].map((f) => FOCUS_TITLE[f]).join(' / ')} rotation, ordered to keep leg days away from hard runs.`);
  if (profile.raceGoal) rationale.push(`Quality runs are tuned toward your ${profile.raceGoal.name}.`);

  // Reported pain overrides the normal week: lighten or swap affected sessions.
  const adapted = adaptPlanForPain(sessions, { ...ctx, profile });
  if (adapted.note) rationale.unshift(adapted.note);
  const reviewed = reviewPlan(adapted.sessions, { ...ctx, profile });
  return { sessions: reviewed.sessions, warnings: reviewed.warnings, targetKm, deload, rationale };
}

/** Human-readable day list, e.g. "Mon, Wed, Fri". */
export function describeDays(days: Weekday[]): string {
  return [...days].sort((a, b) => a - b).map((d) => WEEKDAY_LONG[d].slice(0, 3)).join(', ');
}

/** Which week of a 4-week block a date falls in, given the block start. */
export function blockWeekIndex(blockStart: string, weekStart: string): number {
  return Math.max(0, Math.floor(diffDays(weekStart, blockStart) / 7));
}

