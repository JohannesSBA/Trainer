// Apply a proposal's changes to the schedule (pure). Used for previews and for
// committing an approved recommendation.
import type { PlanChange, Proposal, SessionDraft } from './ai-schemas';
import { getExercise } from './exercises';
import { reviewPlan, type GuardrailContext, type Warning } from './guardrails';
import { nowIso, uuid } from './id';
import type { ScheduledSession, SessionSource } from './types';

export interface Recommendation {
  id: string;
  createdAt: string;
  source: 'ai' | 'deterministic';
  status: 'pending' | 'approved' | 'rejected';
  proposal: Proposal;
  warnings: Warning[];
  /** Indices of changes the user unticked before approving. */
  excluded?: number[];
  conversationId?: string;
}

export function draftToSession(d: SessionDraft, source: SessionSource, id = uuid()): ScheduledSession {
  return {
    id,
    date: d.date,
    kind: d.kind,
    title: d.title,
    strength: d.strength,
    run: d.run ? { ...d.run, structure: d.run.structure ?? [] } : undefined,
    notes: d.notes,
    estMinutes: d.estMinutes,
    status: 'planned',
    source,
    updatedAt: nowIso(),
  };
}

export interface ApplyResult {
  sessions: ScheduledSession[];
  changedIds: Set<string>;
  errors: string[];
}

export function applyChanges(
  sessions: ScheduledSession[],
  changes: PlanChange[],
  source: SessionSource = 'ai',
): ApplyResult {
  const map = new Map(sessions.map((s) => [s.id, { ...s }]));
  const changedIds = new Set<string>();
  const errors: string[] = [];
  const stamp = nowIso();
  for (const c of changes) {
    if (c.op === 'create') {
      const s = draftToSession(c.session, source);
      map.set(s.id, s);
      changedIds.add(s.id);
      continue;
    }
    const cur = map.get(c.sessionId);
    if (!cur) {
      errors.push(`Unknown session ${c.sessionId}`);
      continue;
    }
    if (cur.status === 'completed' && c.op !== 'move') {
      errors.push(`"${cur.title}" is already completed and was left unchanged.`);
      continue;
    }
    switch (c.op) {
      case 'move':
        map.set(cur.id, { ...cur, date: c.toDate, updatedAt: stamp });
        break;
      case 'skip':
        map.set(cur.id, { ...cur, status: 'skipped', updatedAt: stamp });
        break;
      case 'delete':
        map.delete(cur.id);
        break;
      case 'replace': {
        const next = draftToSession(c.session, source, cur.id);
        map.set(cur.id, { ...next, completedRef: undefined });
        break;
      }
    }
    changedIds.add(cur.id);
  }
  // A real session landing on a rest day replaces the rest marker.
  const all = [...map.values()];
  const activeDates = new Set(all.filter((s) => s.kind !== 'rest' && s.status !== 'skipped').map((s) => s.date));
  const result = all.filter((s) => !(s.kind === 'rest' && activeDates.has(s.date) && s.source !== 'manual'));
  return { sessions: result.sort((a, b) => a.date.localeCompare(b.date)), changedIds, errors };
}

/** Validate exercise IDs in a proposal; drop unknown ones rather than inventing exercises. */
export function sanitizeProposal(p: Proposal, customIds: string[] = []): { proposal: Proposal; warnings: Warning[] } {
  const warnings: Warning[] = [];
  const known = (id: string) => !!getExercise(id) || customIds.includes(id);
  const fix = (d: SessionDraft): SessionDraft => {
    if (!d.strength) return d;
    const kept = d.strength.exercises.filter((e) => {
      if (known(e.exerciseId)) return true;
      warnings.push({ code: 'unknown_exercise', severity: 'info', message: `Removed unknown exercise "${e.exerciseId}".` });
      return false;
    });
    const exercises = kept.map((e) => (e.repsMax < e.repsMin ? { ...e, repsMax: e.repsMin } : e));
    return { ...d, strength: { ...d.strength, exercises } };
  };
  const changes = p.changes
    .map((c) => (c.op === 'create' || c.op === 'replace' ? { ...c, session: fix(c.session) } : c))
    .filter((c) => !((c.op === 'create' || c.op === 'replace') && c.session.kind === 'strength' && !c.session.strength?.exercises.length));
  return { proposal: { ...p, changes }, warnings };
}

/** Preview: apply + guardrails, returning what the plan would look like. */
export function previewProposal(
  sessions: ScheduledSession[],
  proposal: Proposal,
  ctx: GuardrailContext,
  excluded: number[] = [],
  source: SessionSource = 'ai',
) {
  const changes = proposal.changes.filter((_, i) => !excluded.includes(i));
  const applied = applyChanges(sessions, changes, source);
  const reviewed = reviewPlan(applied.sessions, ctx, { changedIds: applied.changedIds });
  return { sessions: reviewed.sessions, warnings: reviewed.warnings, errors: applied.errors, changedIds: applied.changedIds };
}
