// Rescheduling for missed sessions and blocked days. Produces a Proposal, so
// every change goes through the same preview-and-approve flow.
import type { PlanChange, Proposal } from './proposal';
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

/** Moves/skips for one week. `fromDate` is the first day sessions may land on. */
function rescheduleWeek(sessions: ScheduledSession[], weekStart: string, fromDate: string, blockedSet: Set<string>, includeMissed: boolean, today: string) {
  const days = weekDates(weekStart).filter((d) => d >= fromDate);
  const week = sessions.filter((s) => startOfWeek(s.date) === weekStart);
  const toPlace = week
    .filter((s) => s.status === 'planned' && s.kind !== 'rest' && s.kind !== 'mobility')
    .filter((s) => blockedSet.has(s.date) || (includeMissed && s.date < fromDate))
    .sort((a, b) => priority(a) - priority(b));
  const changes: PlanChange[] = [];
  const rationale: string[] = [];
  if (!toPlace.length) return { changes, rationale };

  const placing = new Set(toPlace.map((s) => s.id));
  let working = week.filter((s) => !placing.has(s.id));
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
      rationale.push(`${s.title} → ${formatDayLabel(best, today)}${bestCost >= 3 ? ' (paired with an easy session to fit the week)' : ''}.`);
    } else {
      changes.push({ op: 'skip', sessionId: s.id });
      rationale.push(`${s.title} skipped — no slot left that week without stacking hard days.`);
    }
  }
  return { changes, rationale };
}

/**
 * Rearrange sessions around blocked days (in any week from `fromDate` on) and,
 * optionally, catch up this week's missed sessions. Sessions stay within their
 * own week so weekly volume and spacing are preserved.
 */
export function proposeReschedule({ sessions, fromDate, blocked = [], includeMissed = true }: RescheduleInput): Proposal | undefined {
  const blockedSet = new Set(blocked.filter((d) => d >= fromDate));
  const weeks = new Set<string>([...blockedSet].map(startOfWeek));
  if (includeMissed) weeks.add(startOfWeek(fromDate));
  const changes: PlanChange[] = [];
  const rationale: string[] = [];
  for (const ws of [...weeks].sort()) {
    const r = rescheduleWeek(sessions, ws, ws > fromDate ? ws : fromDate, blockedSet, includeMissed && ws === startOfWeek(fromDate), fromDate);
    changes.push(...r.changes);
    rationale.push(...r.rationale);
  }
  if (!changes.length) return undefined;

  const moved = changes.filter((c) => c.op === 'move').length;
  return {
    title: blockedSet.size ? 'Rearranged around your unavailable days' : 'Catch up on missed sessions',
    summary: `${moved} session${moved === 1 ? '' : 's'} moved, ${changes.length - moved} skipped. Hard days stay separated and long runs are protected first.`,
    rationale,
    changes,
  };
}
