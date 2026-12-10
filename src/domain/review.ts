// Weekly training review, computed on the device from the week's plan and logs.
import type { WeeklyReview } from './proposal';
import { adherence, computePRs } from './analytics';
import { addDays, localDate } from './dates';
import { activePain } from './guardrails';
import { sessionVolumeKg } from './progression';
import type { RecoveryFeedback, RunSession, ScheduledSession, Units, WorkoutSession } from './types';
import { formatDistance } from './units';

export function deterministicReview(
  weekStart: string,
  data: { sessions: ScheduledSession[]; workouts: WorkoutSession[]; runs: RunSession[]; recovery: RecoveryFeedback[] },
  units: Units = 'metric',
): WeeklyReview {
  const end = addDays(weekStart, 6);
  const prevStart = addDays(weekStart, -7);
  const inRange = (d: string, a: string, b: string) => d >= a && d <= b;
  const ad = adherence(data.sessions, weekStart, end);
  const km = data.runs.filter((r) => inRange(localDate(r.startedAt), weekStart, end)).reduce((a, r) => a + r.distanceKm, 0);
  const prevKm = data.runs.filter((r) => inRange(localDate(r.startedAt), prevStart, addDays(weekStart, -1))).reduce((a, r) => a + r.distanceKm, 0);
  const ws = data.workouts.filter((w) => w.endedAt && inRange(localDate(w.startedAt), weekStart, end));
  const vol = ws.reduce((a, w) => a + sessionVolumeKg(w), 0);
  const prevVol = data.workouts.filter((w) => w.endedAt && inRange(localDate(w.startedAt), prevStart, addDays(weekStart, -1))).reduce((a, w) => a + sessionVolumeKg(w), 0);
  const prsBefore = new Map(
    computePRs(data.workouts.filter((w) => localDate(w.startedAt) < weekStart), data.runs.filter((r) => localDate(r.startedAt) < weekStart)).map((p) => [p.key, p.value]),
  );
  const prsNow = computePRs(
    data.workouts.filter((w) => localDate(w.startedAt) <= end),
    data.runs.filter((r) => localDate(r.startedAt) <= end),
  ).filter((p) => p.kind !== 'max_weight' && localDate(p.achievedAt) >= weekStart && prsBefore.get(p.key) !== p.value);

  const improved: string[] = [];
  const attention: string[] = [];
  const nextWeek: string[] = [];
  if (ad.rate >= 0.85) improved.push(`Strong consistency — ${ad.completed} of ${ad.planned} planned sessions done.`);
  if (prsNow.length) improved.push(`${prsNow.length} new personal record${prsNow.length > 1 ? 's' : ''}.`);
  if (prevVol > 0 && vol > prevVol * 1.03) improved.push(`Lifting volume up ${Math.round((vol / prevVol - 1) * 100)}% on last week.`);
  if (km > 0 && prevKm > 0 && km >= prevKm && km <= prevKm * 1.12) improved.push(`Running volume grew sensibly to ${formatDistance(km, units, 1)}.`);
  if (ad.skipped >= 2) attention.push(`${ad.skipped} sessions skipped — consider fewer, shorter sessions if time is tight.`);
  if (prevKm > 0 && km > prevKm * 1.15) attention.push(`Running jumped ${Math.round((km / prevKm - 1) * 100)}% — hold volume steady next week.`);
  const rec = data.recovery.filter((r) => inRange(r.date, weekStart, end));
  const sore = rec.filter((r) => r.soreness >= 4).length;
  if (sore >= 2) attention.push('Several high-soreness check-ins — recovery may be lagging.');
  // Only pain reported during the reviewed week counts.
  const pain = activePain(rec, end);
  if (pain) attention.push(`${pain.area} pain reported — train around it and get it checked if it persists.`);

  nextWeek.push(ad.rate < 0.7 ? 'Keep the same plan structure and aim to complete it before adding anything.' : 'Progress loads where you hit the top of your rep ranges.');
  nextWeek.push(km > 0 ? `Keep running around ${formatDistance(Math.min(km * 1.08, (prevKm || km) * 1.1), units, 1)} with most of it easy.` : 'Add one easy run if you want to build aerobic base.');
  if (sore >= 2 || pain) nextWeek.push('Add an extra rest or mobility day.');

  const headline = ad.rate >= 0.85 ? 'Solid, consistent week' : ad.rate >= 0.6 ? 'Good week with room to tighten up' : 'A lighter week — reset and rebuild';
  return { headline, improved: improved.slice(0, 5), attention: attention.slice(0, 5), nextWeek: nextWeek.slice(0, 5) };
}

/**
 * A review is only meaningful once the user has a full week behind them:
 * they started on or before the reviewed week and something was planned or done in it.
 */
export function reviewAvailable(
  weekStart: string,
  data: { sessions: ScheduledSession[]; workouts: WorkoutSession[]; runs: RunSession[] },
  startedOn?: string,
): boolean {
  const end = addDays(weekStart, 6);
  const earliest = [
    ...data.sessions.map((s) => s.date),
    ...data.workouts.map((w) => localDate(w.startedAt)),
    ...data.runs.map((r) => localDate(r.startedAt)),
  ].sort()[0];
  const start = startedOn ?? earliest;
  if (!start || start > weekStart) return false;
  const inWeek = (d: string) => d >= weekStart && d <= end;
  return (
    data.sessions.some((s) => inWeek(s.date) && s.kind !== 'rest') ||
    data.workouts.some((w) => w.endedAt && inWeek(localDate(w.startedAt))) ||
    data.runs.some((r) => inWeek(localDate(r.startedAt)))
  );
}
