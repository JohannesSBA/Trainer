// Structured-output contract between Claude and the app. The Edge Function
// forces Claude to answer through a tool whose input schema is generated from
// these Zod schemas; the app re-validates before anything touches the plan.
//
// NOTE: copied verbatim to supabase/functions/_shared by `npm run sync:shared`.
import { z } from 'zod';

export const RUN_TYPES = ['easy', 'recovery', 'long', 'tempo', 'intervals', 'hills', 'race'] as const;
export const FOCUSES = ['upper', 'lower', 'full', 'push', 'pull', 'legs'] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

export const PlannedExerciseSchema = z.object({
  exerciseId: z.string().min(1).describe('ID from the exercise library provided in context'),
  sets: z.number().int().min(1).max(8),
  repsMin: z.number().int().min(1).max(30),
  repsMax: z.number().int().min(1).max(30),
  targetRpe: z.number().min(5).max(10).optional(),
  targetWeightKg: z.number().min(0).max(500).optional(),
  restSec: z.number().int().min(20).max(420),
  note: z.string().max(200).optional(),
});

export const RunPrescriptionSchema = z.object({
  runType: z.enum(RUN_TYPES),
  distanceKm: z.number().min(0.5).max(45).optional(),
  durationMin: z.number().min(5).max(300).optional(),
  paceMinSecPerKm: z.number().min(150).max(900).optional().describe('faster bound, seconds per km'),
  paceMaxSecPerKm: z.number().min(150).max(900).optional().describe('slower bound, seconds per km'),
  warmup: z.string().max(200).optional(),
  cooldown: z.string().max(200).optional(),
  structure: z.array(z.string().max(160)).max(8),
  purpose: z.string().max(240),
});

export const SessionDraftSchema = z.object({
  date: isoDate,
  kind: z.enum(['strength', 'run', 'rest', 'mobility']),
  title: z.string().min(1).max(60),
  strength: z.object({ focus: z.enum(FOCUSES), exercises: z.array(PlannedExerciseSchema).min(1).max(10) }).optional(),
  run: RunPrescriptionSchema.optional(),
  notes: z.string().max(300).optional(),
  estMinutes: z.number().int().min(5).max(300).optional(),
});

export const PlanChangeSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('move'), sessionId: z.string(), toDate: isoDate }),
  z.object({ op: z.literal('skip'), sessionId: z.string() }),
  z.object({ op: z.literal('delete'), sessionId: z.string() }),
  z.object({ op: z.literal('replace'), sessionId: z.string(), session: SessionDraftSchema }),
  z.object({ op: z.literal('create'), session: SessionDraftSchema }),
]);

export const ProposalSchema = z.object({
  title: z.string().max(80),
  summary: z.string().max(400),
  rationale: z.array(z.string().max(300)).max(8),
  changes: z.array(PlanChangeSchema).min(1).max(40),
});

export const CoachResponseSchema = z.object({
  reply: z.string().max(2500).describe('Conversational answer shown to the user. Plain text, short paragraphs.'),
  proposal: ProposalSchema.optional().describe('Only when suggesting concrete changes to the training plan.'),
  safetyConcern: z.boolean().optional().describe('True if the user reported symptoms that warrant professional care.'),
});

export const WeeklyReviewSchema = z.object({
  headline: z.string().max(120),
  improved: z.array(z.string().max(200)).max(5),
  attention: z.array(z.string().max(200)).max(5),
  nextWeek: z.array(z.string().max(200)).max(5),
});

export type SessionDraft = z.infer<typeof SessionDraftSchema>;
export type PlanChange = z.infer<typeof PlanChangeSchema>;
export type Proposal = z.infer<typeof ProposalSchema>;
export type CoachResponse = z.infer<typeof CoachResponseSchema>;
export type WeeklyReview = z.infer<typeof WeeklyReviewSchema>;
