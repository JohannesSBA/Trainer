// Explicit training rules. Every plan — deterministic or AI-generated — passes
// through these before the user sees it. Numeric overreach is clamped; pattern
// problems (stacked hard days, training through pain) become visible warnings.
import { addDays, diffDays, startOfWeek, localDate } from './dates';
import { clampTargetWeight, lastPerformance } from './progression';
import type {
  Experience,
  FitnessProfile,
  RecoveryFeedback,
  RunSession,
  ScheduledSession,
  WorkoutSession,
} from './types';

export interface GuardrailContext {
  profile: FitnessProfile;
  runs: RunSession[];
  workouts: WorkoutSession[];
  recovery: RecoveryFeedback[];
  /** Reference date ("today"). */
  date: string;
}

export interface Warning {
  code:
    | 'stacked_hard'
    | 'hard_after_legs'
    | 'no_rest_day'
    | 'run_volume_clamped'
    | 'load_clamped'
    | 'pain_reported'
    | 'low_readiness'
    | 'unknown_exercise'
    | 'long_run_share';
  message: string;
  sessionId?: string;
  severity: 'info' | 'warn' | 'block';
}

const HARD_RUNS = new Set(['tempo', 'intervals', 'hills', 'race', 'long']);

export function isHard(s: ScheduledSession): boolean {
  if (s.status === 'skipped' || s.kind === 'rest' || s.kind === 'mobility') return false;
  if (s.kind === 'run') return HARD_RUNS.has(s.run?.runType ?? 'easy');
  return s.strength?.focus === 'lower' || s.strength?.focus === 'legs' || s.strength?.focus === 'full';
}

export function isLegHeavy(s: ScheduledSession): boolean {
  return s.kind === 'strength' && s.status !== 'skipped' && ['lower', 'legs', 'full'].includes(s.strength?.focus ?? '');
}

export function isHardRun(s: ScheduledSession): boolean {
  return s.kind === 'run' && s.status !== 'skipped' && HARD_RUNS.has(s.run?.runType ?? 'easy');
}

export function weekRunKm(sessions: ScheduledSession[]): number {
  return sessions
    .filter((s) => s.kind === 'run' && s.status !== 'skipped')
    .reduce((a, s) => a + (s.run?.distanceKm ?? 0), 0);
}

/** Average weekly km over the last three full weeks, falling back to the profile. */
export function baselineWeeklyKm(runs: RunSession[], profile: FitnessProfile, refDate: string): number {
  const thisWeek = startOfWeek(refDate);
  const from = addDays(thisWeek, -21);
  const recent = runs.filter((r) => {
    const d = localDate(r.startedAt);
    return d >= from && d < thisWeek;
  });
  if (!recent.length) return profile.weeklyRunKm;
  const km = recent.reduce((a, r) => a + r.distanceKm, 0);
  const weeksWithRuns = new Set(recent.map((r) => startOfWeek(localDate(r.startedAt)))).size;
  // Average over weeks that had running so one missed week doesn't crater the base.
  return km / Math.max(1, weeksWithRuns);
}

/** Largest weekly run volume allowed given the recent base (≈10% rule). */
export function weeklyKmCap(baselineKm: number, experience: Experience): number {
  if (baselineKm < 10) return baselineKm + (experience === 'beginner' ? 2 : 3);
  const pct = experience === 'beginner' ? 0.08 : 0.1;
  return Math.round(baselineKm * (1 + pct) * 10) / 10;
}

/** Most recent pain report within the last 7 days, if severity is meaningful. */
export function activePain(recovery: RecoveryFeedback[], date: string) {
  const recent = recovery
    .filter((r) => r.pain && r.pain.severity >= 4 && Math.abs(diffDays(date, r.date)) <= 7)
    .sort((a, b) => b.date.localeCompare(a.date));
  return recent[0]?.pain;
}

/** Readiness 0–1 from the latest check-in (≤ 2 days old). */
export function readiness(recovery: RecoveryFeedback[], date: string): number | undefined {
  const r = [...recovery].filter((x) => Math.abs(diffDays(date, x.date)) <= 2).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!r) return undefined;
  const score = (r.energy + (6 - r.soreness) + r.sleep + (6 - r.stress)) / 20;
  return Math.max(0, Math.min(1, score));
}

/**
 * Review a set of sessions for one or more weeks. Returns corrected sessions
 * (clamped numbers) plus warnings. Never silently deletes a session.
 */
export function reviewPlan(
  sessions: ScheduledSession[],
  ctx: GuardrailContext,
  opts: { changedIds?: Set<string> } = {},
): { sessions: ScheduledSession[]; warnings: Warning[] } {
  const warnings: Warning[] = [];
  const touched = (id: string) => !opts.changedIds || opts.changedIds.has(id);
  let out = sessions.map((s) => ({ ...s }));

  // 1. Run volume per week.
  const baseline = baselineWeeklyKm(ctx.runs, ctx.profile, ctx.date);
  const cap = weeklyKmCap(baseline, ctx.profile.experience);
  const weeks = new Map<string, ScheduledSession[]>();
  for (const s of out) {
    const w = startOfWeek(s.date);
    weeks.set(w, [...(weeks.get(w) ?? []), s]);
  }
  for (const [wk, list] of weeks) {
    const km = weekRunKm(list);
    // Weeks further out may progress one more step from this week's cap, never more.
    const weeksAhead = Math.max(0, Math.round(diffDays(wk, startOfWeek(ctx.date)) / 7));
    const weekCap = weeksAhead <= 0 ? cap : weeklyKmCap(cap, ctx.profile.experience);
    if (km > weekCap + 0.05) {
      const scale = weekCap / km;
      const ids = new Set(list.filter((s) => s.kind === 'run').map((s) => s.id));
      out = out.map((s) =>
        ids.has(s.id) && s.run?.distanceKm
          ? { ...s, run: { ...s.run, distanceKm: Math.round(s.run.distanceKm * scale * 10) / 10 } }
          : s,
      );
      warnings.push({
        code: 'run_volume_clamped',
        severity: 'info',
        message: `Week of ${wk}: running reduced from ${km.toFixed(1)} km to ${weekCap.toFixed(1)} km to keep weekly increases near 10% of your recent base (${baseline.toFixed(1)} km).`,
      });
    }
    const longest = Math.max(0, ...list.filter((s) => s.kind === 'run').map((s) => s.run?.distanceKm ?? 0));
    const totalAfter = weekRunKm(out.filter((s) => startOfWeek(s.date) === wk));
    if (totalAfter >= 15 && longest / totalAfter > 0.45) {
      warnings.push({
        code: 'long_run_share',
        severity: 'warn',
        message: `Week of ${wk}: the long run is ${Math.round((longest / totalAfter) * 100)}% of weekly volume. Above ~40% raises injury risk.`,
      });
    }
  }

  // 2. Strength load caps vs. recent history.
  out = out.map((s) => {
    if (s.kind !== 'strength' || !s.strength || !touched(s.id)) return s;
    const exercises = s.strength.exercises.map((pe) => {
      if (pe.targetWeightKg === undefined) return pe;
      const last = lastPerformance(pe.exerciseId, ctx.workouts);
      const top = last ? Math.max(...last.sets.map((x) => x.weightKg)) : undefined;
      const clamped = clampTargetWeight(pe.targetWeightKg, top, ctx.profile.units);
      if (clamped < pe.targetWeightKg) {
        warnings.push({
          code: 'load_clamped',
          severity: 'info',
          sessionId: s.id,
          message: `${s.title}: target load for ${pe.exerciseId.replace(/_/g, ' ')} capped at ${clamped.toFixed(1)} kg (max ~5% above your last working weight).`,
        });
        return { ...pe, targetWeightKg: clamped };
      }
      return pe;
    });
    return { ...s, strength: { ...s.strength, exercises: exercises.map((e) => ({ ...e, sets: Math.min(e.sets, 6) })) } };
  });

  // 3. Day-to-day stacking.
  const byDate = new Map<string, ScheduledSession[]>();
  for (const s of out) byDate.set(s.date, [...(byDate.get(s.date) ?? []), s]);
  const dates = [...byDate.keys()].sort();
  for (const d of dates) {
    const prev = byDate.get(addDays(d, -1)) ?? [];
    const cur = byDate.get(d) ?? [];
    const hardRunToday = cur.find(isHardRun);
    if (hardRunToday && prev.some(isLegHeavy)) {
      warnings.push({
        code: 'hard_after_legs',
        severity: 'warn',
        sessionId: hardRunToday.id,
        message: `${hardRunToday.title} on ${d} follows a leg-heavy lift. Consider swapping order or keeping the run easy.`,
      });
    } else if (cur.some(isHard) && prev.some(isHard)) {
      const s = cur.find(isHard)!;
      if (touched(s.id) || prev.some((p) => touched(p.id) && isHard(p))) {
        warnings.push({
          code: 'stacked_hard',
          severity: 'warn',
          sessionId: s.id,
          message: `Back-to-back hard days on ${addDays(d, -1)} and ${d}.`,
        });
      }
    }
    if (cur.filter(isHard).length >= 2) {
      warnings.push({ code: 'stacked_hard', severity: 'warn', message: `Two hard sessions on ${d}.` });
    }
  }

  // 4. At least one rest day per week.
  for (const [wk, list] of weeks) {
    const active = new Set(list.filter((s) => s.kind !== 'rest' && s.status !== 'skipped').map((s) => s.date));
    if (active.size >= 7) {
      warnings.push({ code: 'no_rest_day', severity: 'warn', message: `Week of ${wk} has no rest day.` });
    }
  }

  // 5. Pain and readiness.
  const pain = activePain(ctx.recovery, ctx.date);
  if (pain) {
    warnings.push({
      code: 'pain_reported',
      severity: pain.severity >= 7 ? 'block' : 'warn',
      message:
        pain.severity >= 7
          ? `You reported significant ${pain.area} pain (${pain.severity}/10). Hard sessions shouldn't be trained through — please get it checked by a qualified professional.`
          : `You reported ${pain.area} pain (${pain.severity}/10). Avoid movements that aggravate it.`,
    });
  }
  const r = readiness(ctx.recovery, ctx.date);
  if (r !== undefined && r < 0.4) {
    warnings.push({ code: 'low_readiness', severity: 'warn', message: 'Recent check-in shows low readiness. Favor easy or rest days.' });
  }

  return { sessions: out, warnings };
}
