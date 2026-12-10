// A proposal is a set of plan changes the user previews and approves before
// anything is saved. The deterministic planner and rescheduler produce them.
import type { RunPrescription, SessionKind, StrengthFocus, PlannedExercise } from './types';

export interface SessionDraft {
  date: string; // YYYY-MM-DD
  kind: SessionKind;
  title: string;
  strength?: { focus: StrengthFocus; exercises: PlannedExercise[] };
  run?: RunPrescription;
  notes?: string;
  estMinutes?: number;
}

export type PlanChange =
  | { op: 'move'; sessionId: string; toDate: string }
  | { op: 'skip'; sessionId: string }
  | { op: 'delete'; sessionId: string }
  | { op: 'replace'; sessionId: string; session: SessionDraft }
  | { op: 'create'; session: SessionDraft };

export interface Proposal {
  title: string;
  summary: string;
  rationale: string[];
  changes: PlanChange[];
}

export interface WeeklyReview {
  headline: string;
  improved: string[];
  attention: string[];
  nextWeek: string[];
}
