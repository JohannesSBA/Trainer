// Deterministic rescheduling for missed sessions and blocked days. Produces the
// same Proposal shape the AI uses, so both go through one approval flow.
import type { PlanChange, Proposal } from './ai-schemas';
import { addDays, formatDayLabel, startOfWeek, weekDates } from './dates';
import { isHard, isHardRun, isLegHeavy } from './guardrails';
import type { ScheduledSession } from './types';

/** Lower number = more important to keep. */
function priority(s: ScheduledSession): number {
  if (s.kind === 'run') {
    const t = s.run?.runType;
    if (t === 'long') return 0;
    if (t === 'tempo' || t === 'intervals' || t === 'race' || t === 'hills') return 1;
    return 4;
  }
  if (s.kind === 'strength') return 2;
  return 9;
}

function placementCost(s: ScheduledSession, date: string, schedule: ScheduledSession[]): number {
  const on = (d: string) => schedule.filter((x) => x.date === d && x.kind !== 'rest' && x.status !== 'skipped' && x.id !== s.id);
  const same = on(date);
  const prev = on(addDays(date, -1));
  const next = on(addDays(date, 1));
  let cost = 0;
  if (same.length >= 2) return Infinity;
  if (same.length === 1) {
    // Doubling up is acceptable only for an easy run + lift.
    const other = same[0];
    const easyPair = (x: ScheduledSession, y: ScheduledSession) => x.kind === 'run' && !isHardRun(x) && y.kind === 'strength';
    cost += easyPair(s, other) || easyPair(other, s) ? 3 : 12;
    if (isHard(s) && isHard(other)) cost += 20;
  }
  if (isHard(s)) {
    if (prev.some(isHard)) cost += 6;
    if (next.some(isHard)) cost += 6;
  }
  if (isHardRun(s) && prev.some(isLegHeavy)) cost += 5;
  if (isLegHeavy(s) && next.some(isHardRun)) cost += 5;
  return cost;
}

export interface RescheduleInput {
  sessions: ScheduledSession[];
  /** Today; nothing is placed before this date. */
  fromDate: string;
  /** Dates the user cannot train. */
  blocked?: string[];
  /** Also treat past, still-planned sessions this week as missed. */
  includeMissed?: boolean;
}

export function proposeReschedule({ sessions, fromDate, blocked = [], includeMissed = true }: RescheduleInput): Proposal | undefined {
  const weekStart = startOfWeek(fromDate);
  const days = weekDates(weekStart).filter((d) => d >= fromDate);
  const blockedSet = new Set(blocked);
  const week = sessions.filter((s) => startOfWeek(s.date) === weekStart);

  const toPlace = week
    .filter((s) => s.status === 'planned' && s.kind !== 'rest' && s.kind !== 'mobility')
    .filter((s) => blockedSet.has(s.date) || (includeMissed && s.date < fromDate))
    .sort((a, b) => priority(a) - priority(b));
  if (!toPlace.length) return undefined;

  const placing = new Set(toPlace.map((s) => s.id));
  let working = week.filter((s) => !placing.has(s.id));
  const changes: PlanChange[] = [];
  const rationale: string[] = [];
  const freeDays = days.filter((d) => !blockedSet.has(d));

  for (const s of toPlace) {
    let best: string | undefined;
    let bestCost = Infinity;
    for (const d of freeDays) {
      const c = placementCost(s, d, working) + (d === s.date ? 0 : 0.1);
      if (c < bestCost) {
        bestCost = c;
        best = d;
      }
    }
    // Low-priority sessions are dropped rather than squeezed in at a high cost.
    const threshold = priority(s) >= 4 ? 6 : 13;
    if (best && bestCost <= threshold) {
      changes.push({ op: 'move', sessionId: s.id, toDate: best });
      working = [...working, { ...s, date: best }];
      rationale.push(`${s.title} → ${formatDayLabel(best, fromDate)}${bestCost >= 3 ? ' (paired with an easy session to fit the week)' : ''}.`);
    } else {
      changes.push({ op: 'skip', sessionId: s.id });
      rationale.push(`${s.title} skipped — no slot left this week without stacking hard days.`);
    }
  }

  const moved = changes.filter((c) => c.op === 'move').length;
  return {
    title: blocked.length ? 'Rearranged around your unavailable days' : 'Catch up on missed sessions',
    summary: `${moved} session${moved === 1 ? '' : 's'} moved, ${changes.length - moved} skipped. Hard days stay separated and long runs are protected first.`,
    rationale,
    changes,
  };
}
