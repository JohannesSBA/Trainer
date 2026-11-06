// Deterministic coach used when no API key / backend is configured, when the
// device is offline, or when the AI budget is exhausted. Handles the most
// common requests with the same planner and guardrails, and says plainly when
// a question needs the AI coach.
import type { CoachResponse, PlanChange, Proposal } from '@/domain/ai-schemas';
import { addDays, formatDayLabel, startOfWeek, today, WEEKDAY_LONG, weekday, weekDates } from '@/domain/dates';
import { activePain, readiness } from '@/domain/guardrails';
import { buildStrength, buildWeekPlan, blockWeekIndex, FOCUS_TITLE, RUN_TITLE } from '@/domain/planner';
import { proposeReschedule } from '@/domain/reschedule';
import type { ScheduledSession } from '@/domain/types';
import type { Store } from '@/state/store';
import { guardCtx } from '@/state/store';

const DAY_WORDS = WEEKDAY_LONG.map((d) => d.toLowerCase());

function mentionedDays(text: string, ref: string): string[] {
  const t = text.toLowerCase();
  const week = weekDates(startOfWeek(ref));
  const out = new Set<string>();
  DAY_WORDS.forEach((d, i) => {
    if (t.includes(d) || new RegExp(`\\b${d.slice(0, 3)}\\b`).test(t)) out.add(week[i] < ref ? addDays(week[i], 7) : week[i]);
  });
  if (/\btoday\b/.test(t)) out.add(ref);
  if (/\btomorrow\b/.test(t)) out.add(addDays(ref, 1));
  return [...out].sort();
}

const describe = (s: ScheduledSession) =>
  s.kind === 'run' && s.run ? `${s.title} (${s.run.distanceKm ?? '?'} km)` : s.kind === 'strength' ? `${s.title} — ${s.strength?.exercises.length ?? 0} exercises` : s.title;

export function offlineCoach(text: string, state: Store): CoachResponse {
  const ref = today();
  const t = text.toLowerCase();
  const todays = state.sessions.filter((s) => s.date === ref && s.status === 'planned' && s.kind !== 'rest');
  const ctx = guardCtx(state, ref);

  // Safety first.
  if (/(chest pain|faint|dizz|can'?t breathe|short(ness)? of breath|numb|sharp pain|injur)/.test(t)) {
    const changes: PlanChange[] = todays.map((s) => ({ op: 'skip', sessionId: s.id }));
    return {
      reply:
        "That sounds like something to take seriously. Please don't train through it — rest today and get it checked by a doctor or physio, especially if it's sharp, worsening, or comes with dizziness or chest symptoms. I can clear today's session for you.",
      safetyConcern: true,
      proposal: changes.length ? { title: 'Rest today', summary: "Skip today's training while you get this checked.", rationale: ['Training through pain or concerning symptoms risks making it worse.'], changes } : undefined,
    };
  }

  // Can't train on certain days → reschedule.
  if (/(can'?t|cannot|won'?t be able to|busy|unavailable|no time).*(train|work ?out|run|lift|make it)|rearrange|reschedule|move my/.test(t)) {
    const blocked = mentionedDays(t, ref);
    const p = proposeReschedule({ sessions: state.sessions, fromDate: ref, blocked, includeMissed: !blocked.length });
    if (!p) return { reply: blocked.length ? `There's nothing planned on ${blocked.map((d) => formatDayLabel(d)).join(' or ')} that needs moving.` : 'Nothing needs rescheduling right now — you are on track this week.' };
    return { reply: `Here's a rearranged week around ${blocked.length ? blocked.map((d) => WEEKDAY_LONG[weekday(d)]).join(' and ') : 'the sessions you missed'}. Hard days stay separated; lower-priority easy runs are dropped first if the week gets tight.`, proposal: p };
  }

  // Short on time.
  const mins = t.match(/(\d{2,3})\s*(min|minutes)/);
  if (mins && todays.length) {
    const m = Number(mins[1]);
    const s = todays[0];
    const changes: PlanChange[] = [];
    if (s.kind === 'strength' && s.strength && state.profile) {
      const exercises = buildStrength(s.strength.focus, state.profile, ctx, { minutes: m }).slice(0, Math.max(3, Math.floor(m / 10)));
      changes.push({ op: 'replace', sessionId: s.id, session: { date: s.date, kind: 'strength', title: `${FOCUS_TITLE[s.strength.focus]} (${m} min)`, strength: { focus: s.strength.focus, exercises: exercises.map((e) => ({ ...e, sets: Math.min(e.sets, 3) })) }, estMinutes: m } });
    } else if (s.kind === 'run' && s.run) {
      const pace = ((s.run.paceMinSecPerKm ?? 330) + (s.run.paceMaxSecPerKm ?? 360)) / 2;
      const km = Math.max(2, Math.round(((m * 60) / pace) * 0.9 * 10) / 10);
      changes.push({ op: 'replace', sessionId: s.id, session: { date: s.date, kind: 'run', title: `${s.title} (short)`, run: { ...s.run, distanceKm: Math.min(km, s.run.distanceKm ?? km), structure: s.run.runType === 'easy' ? [`${km} km easy`] : s.run.structure }, estMinutes: m } });
    }
    if (changes.length) return { reply: `With ${m} minutes, I'd keep the key work and trim the rest. Here's a condensed version of ${s.title}.`, proposal: { title: `Fit today into ${m} min`, summary: describe(s), rationale: ['Keeps the main compound lifts / quality distance; cuts accessories and extra sets.'], changes } };
  }

  // Tired / sore.
  if (/(exhausted|tired|fatigued|sore|wrecked|drained|slept badly|bad sleep)/.test(t)) {
    const hard = todays.find((s) => s.kind === 'run' ? s.run?.runType !== 'easy' && s.run?.runType !== 'recovery' : true);
    if (hard && state.profile) {
      const easy = { date: hard.date, kind: 'run' as const, title: RUN_TITLE.recovery, run: { runType: 'recovery' as const, distanceKm: Math.min(5, hard.run?.distanceKm ?? 4), structure: ['20–30 min very easy, walk breaks are fine'], purpose: 'Keep moving without adding fatigue.' } };
      const changes: PlanChange[] = [{ op: 'replace', sessionId: hard.id, session: easy }];
      return {
        reply: `Feeling run down is a signal worth listening to. I'd swap today's ${hard.title.toLowerCase()} for an easy recovery jog or full rest. If you'd rather keep the original session, ask me to move it later in the week. One lighter day costs nothing; pushing through fatigue usually costs more.`,
        proposal: { title: 'Lighter day', summary: `Replace ${hard.title} with a recovery run (or rest).`, rationale: ['Low readiness → favor easy volume.', 'Hard sessions are more productive when recovered.'], changes },
      };
    }
    return { reply: "Then take it easy — today is light already. A walk, mobility work, and an early night will do more than extra training. Log a recovery check-in so the plan adapts." };
  }

  // Plan next week.
  if (/(plan|generate|build).*(next week|week)/.test(t) && state.profile) {
    const ws = /next/.test(t) ? addDays(startOfWeek(ref), 7) : startOfWeek(ref);
    const res = buildWeekPlan(state.profile, ws, ctx, { weekIndex: blockWeekIndex(state.blockStart ?? ws, ws) });
    const existing = state.sessions.filter((s) => s.date >= (ws < ref ? ref : ws) && s.date <= addDays(ws, 6) && s.status === 'planned');
    const changes: PlanChange[] = [
      ...existing.map((s) => ({ op: 'delete' as const, sessionId: s.id })),
      ...res.sessions.filter((s) => s.date >= ref).map((s) => ({ op: 'create' as const, session: { date: s.date, kind: s.kind, title: s.title, strength: s.strength, run: s.run, estMinutes: s.estMinutes } })),
    ];
    const p: Proposal = { title: `Plan for week of ${formatDayLabel(ws)}`, summary: `${res.sessions.filter((s) => s.kind !== 'rest').length} sessions, ~${res.targetKm.toFixed(1)} km running.`, rationale: res.rationale, changes };
    return { reply: 'Here is a plan built from your profile and recent training. Review it below.', proposal: p };
  }

  // What should I train today?
  if (/(today|what should i|what'?s (on|next))/.test(t)) {
    const r = readiness(state.recovery, ref);
    const pain = activePain(state.recovery, ref);
    if (!todays.length) {
      const next = state.sessions.find((s) => s.date > ref && s.status === 'planned' && s.kind !== 'rest');
      return { reply: `Today is a rest day.${next ? ` Next up: ${describe(next)} on ${formatDayLabel(next.date)}.` : ''} Light walking or mobility is a good use of it.` };
    }
    return {
      reply: `Today: ${todays.map(describe).join(' and ')}.${r !== undefined && r < 0.45 ? ' Your last check-in shows low readiness — keep it on the easy side or ask me to lighten it.' : ''}${pain ? ` You noted ${pain.area} pain; skip anything that aggravates it.` : ''}`,
    };
  }

  return {
    reply:
      "I'm running in offline mode, so I can handle things like \"what should I train today?\", \"I can't train Thursday or Friday\", \"I only have 30 minutes\", \"I'm exhausted\", or \"plan next week\". Connect the AI coach in Settings for open-ended coaching questions.",
  };
}

