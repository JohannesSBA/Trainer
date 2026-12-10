// Plan adjustments when the user reports pain. This is not medical advice: it
// only removes or lightens load on the affected area and never prescribes
// training through significant pain.
import { addDays } from './dates';
import { activePain, isHardRun, isLegHeavy, type GuardrailContext } from './guardrails';
import { nowIso } from './id';
import { buildRun, buildStrength, FOCUS_TITLE } from './planner';
import type { PlanChange, Proposal } from './proposal';
import type { FitnessProfile, ScheduledSession, StrengthFocus } from './types';

export type PainRegion = 'lower' | 'upper' | 'back' | 'other';

const LOWER = ['knee', 'ankle', 'achilles', 'shin', 'hip', 'hamstring', 'calf', 'foot', 'quad', 'groin'];
const UPPER = ['shoulder', 'elbow', 'wrist', 'neck', 'chest', 'bicep', 'tricep'];

export function painRegion(area: string): PainRegion {
  const a = area.toLowerCase();
  if (a.includes('back')) return 'back';
  if (LOWER.some((x) => a.includes(x))) return 'lower';
  if (UPPER.some((x) => a.includes(x))) return 'upper';
  return 'other';
}

const UPPER_FOCI: StrengthFocus[] = ['upper', 'push', 'pull'];

/**
 * Return an adjusted copy of one session for the given pain, or undefined if
 * it can stay as planned. Completed/skipped sessions are never touched.
 */
export function adaptSession(
  s: ScheduledSession,
  pain: { area: string; severity: number },
  profile: FitnessProfile,
  ctx: Pick<GuardrailContext, 'workouts'>,
): ScheduledSession | undefined {
  if (s.status !== 'planned' || s.kind === 'rest' || s.kind === 'mobility') return undefined;
  const region = painRegion(pain.area);
  const severe = pain.severity >= 7;
  const area = pain.area.toLowerCase();
  const stamp = nowIso();
  const mobility = (title: string, why: string): ScheduledSession => ({
    ...s,
    kind: 'mobility',
    title,
    strength: undefined,
    run: undefined,
    notes: why,
    estMinutes: 20,
    updatedAt: stamp,
  });
  const strength = (focus: StrengthFocus, why: string): ScheduledSession => {
    // variant 1 picks different movements from the regular session of that focus.
    const exercises = buildStrength(focus, profile, ctx, { variant: 1 });
    return {
      ...s,
      kind: 'strength',
      title: `${FOCUS_TITLE[focus]} (${area}-friendly)`,
      strength: { focus, exercises },
      run: undefined,
      notes: why,
      estMinutes: Math.round(exercises.reduce((a, e) => a + e.sets * (e.restSec + 45), 0) / 60),
      updatedAt: stamp,
    };
  };
  const easier = (why: string): ScheduledSession | undefined => {
    if (s.kind !== 'run' || !s.run) return undefined;
    const km = Math.max(2, (s.run.distanceKm ?? 5) * 0.7);
    return { ...s, title: 'Easy Run', run: buildRun('easy', km, profile), notes: why, updatedAt: stamp };
  };

  if (region === 'lower') {
    if (s.kind === 'run') {
      return severe
        ? mobility('Rest from running', `No running while your ${area} is at ${pain.severity}/10. Easy walking, swimming or upper-body work instead.`)
        : isHardRun(s)
          ? easier(`Easy instead of hard while your ${area} settles.`)
          : undefined;
    }
    if (isLegHeavy(s)) {
      return severe
        ? strength('upper', `Swapped from ${s.title} to spare your ${area}.`)
        : { ...s, notes: `Go lighter on legs and skip anything that hurts your ${area}.`, strength: s.strength && { ...s.strength, exercises: s.strength.exercises.map((e) => ({ ...e, sets: Math.max(2, e.sets - 1) })) }, updatedAt: stamp };
    }
    return undefined;
  }
  if (region === 'upper') {
    if (s.kind === 'strength' && s.strength && (UPPER_FOCI.includes(s.strength.focus) || s.strength.focus === 'full')) {
      return severe
        ? strength('lower', `Swapped from ${s.title} to spare your ${area}.`)
        : { ...s, notes: `Go lighter on upper body and skip anything that hurts your ${area}.`, updatedAt: stamp };
    }
    return undefined;
  }
  if (region === 'back') {
    if (s.kind === 'strength') return severe ? mobility('Mobility (back-friendly)', 'Gentle mobility only while your back settles.') : { ...s, notes: 'Avoid heavy squats and deadlifts; keep loads light.', updatedAt: stamp };
    if (isHardRun(s)) return severe ? mobility('Walk or rest', 'No hard running while your back is sore.') : easier('Easy instead of hard while your back settles.');
    return undefined;
  }
  // Unknown area: only soften hard sessions when severe.
  if (severe && s.kind === 'run' && isHardRun(s)) return easier(`Easy only while your ${area} settles.`);
  return undefined;
}

/** Apply pain adjustments to every session in a list (used when building a week). */
export function adaptPlanForPain(sessions: ScheduledSession[], ctx: GuardrailContext): { sessions: ScheduledSession[]; note?: string } {
  const pain = activePain(ctx.recovery, ctx.date);
  if (!pain) return { sessions };
  let changed = 0;
  const out = sessions.map((s) => {
    const a = adaptSession(s, pain, ctx.profile, ctx);
    if (a) changed++;
    return a ?? s;
  });
  return { sessions: out, note: changed ? `Adjusted ${changed} session${changed > 1 ? 's' : ''} for your ${pain.area.toLowerCase()} pain (${pain.severity}/10).` : undefined };
}

/** A reviewable proposal that adapts the next `days` of planned sessions to reported pain. */
export function painProposal(sessions: ScheduledSession[], ctx: GuardrailContext, days = 7): Proposal | undefined {
  const pain = activePain(ctx.recovery, ctx.date);
  if (!pain) return undefined;
  const end = addDays(ctx.date, days - 1);
  const changes: PlanChange[] = [];
  const rationale: string[] = [];
  for (const s of sessions.filter((x) => x.date >= ctx.date && x.date <= end)) {
    const a = adaptSession(s, pain, ctx.profile, ctx);
    if (!a) continue;
    changes.push({ op: 'replace', sessionId: s.id, session: { date: a.date, kind: a.kind, title: a.title, strength: a.strength, run: a.run, notes: a.notes, estMinutes: a.estMinutes } });
    if (a.notes) rationale.push(a.notes);
  }
  if (!changes.length) return undefined;
  const area = pain.area.toLowerCase();
  return {
    title: `Adjust the next ${days} days for your ${area}`,
    summary: `${changes.length} session${changes.length > 1 ? 's' : ''} changed to take load off your ${area}. If the pain is sharp, worsening or not improving, please get it checked by a doctor or physio.`,
    rationale: [...new Set(rationale)],
    changes,
  };
}
