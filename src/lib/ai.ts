// Client side of the AI coach. Calls the authenticated Supabase Edge Function;
// the Anthropic key never reaches the device. Falls back to the deterministic
// coach whenever AI is unavailable.
import { CoachResponseSchema, WeeklyReviewSchema, type CoachResponse, type WeeklyReview } from '@/domain/ai-schemas';
import { buildCoachContext } from '@/domain/coach-context';
import { today } from '@/domain/dates';
import { useStore, type Store } from '@/state/store';

import { offlineCoach } from './offline-coach';
import { supabase, supabaseConfigured } from './supabase';

export type AiAvailability = { ok: true } | { ok: false; reason: string };

export async function aiAvailability(s: Store = useStore.getState()): Promise<AiAvailability> {
  if (!s.ai.enabled) return { ok: false, reason: 'AI coach is turned off in Settings.' };
  if (!supabaseConfigured || !supabase) return { ok: false, reason: 'Backend not configured — using offline coach.' };
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { ok: false, reason: 'Sign in to use the AI coach.' };
  const day = s.aiUsage.find((u) => u.date === today());
  if (day && day.requests >= s.ai.dailyRequestLimit) return { ok: false, reason: 'Daily AI limit reached (change it in Settings).' };
  const month = s.aiUsage.filter((u) => u.date >= today().slice(0, 7)).reduce((a, u) => a + u.inputTokens + u.outputTokens, 0);
  if (month >= s.ai.monthlyTokenBudget) return { ok: false, reason: 'Monthly AI token budget reached.' };
  return { ok: true };
}

class AiError extends Error {}

async function invoke(body: Record<string, unknown>) {
  const { data, error } = await supabase!.functions.invoke('coach', { body });
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      const j = ctx ? await ctx.json() : undefined;
      if (j?.message) msg = j.message;
    } catch {}
    throw new AiError(msg);
  }
  const usage = data?.usage as { input_tokens: number; output_tokens: number } | undefined;
  if (usage && !data.cached) useStore.getState().recordAiUsage(usage.input_tokens, usage.output_tokens);
  return data?.data as unknown;
}

function context(s: Store) {
  return buildCoachContext({ profile: s.profile!, sessions: s.sessions, workouts: s.workouts, runs: s.runs, recovery: s.recovery, date: today() });
}

export interface CoachResult {
  response: CoachResponse;
  mode: 'ai' | 'offline';
  notice?: string;
}

export async function askCoach(text: string): Promise<CoachResult> {
  const s = useStore.getState();
  const avail = await aiAvailability(s);
  if (!avail.ok) return { response: offlineCoach(text, s), mode: 'offline', notice: avail.reason };
  try {
    const history = s.messages.filter((m) => !m.error).slice(-9).map((m) => ({ role: m.role, text: m.text }));
    const raw = await invoke({ mode: 'chat', context: context(s), messages: [...history, { role: 'user', text }] });
    const parsed = CoachResponseSchema.safeParse(raw);
    if (!parsed.success) throw new AiError('Unexpected response format.');
    return { response: parsed.data, mode: 'ai' };
  } catch (e) {
    return { response: offlineCoach(text, s), mode: 'offline', notice: `AI unavailable (${e instanceof Error ? e.message : 'error'}) — answered offline.` };
  }
}

export async function aiPlanWeek(weekStart: string, prompt?: string): Promise<CoachResponse | undefined> {
  const s = useStore.getState();
  const avail = await aiAvailability(s);
  if (!avail.ok) throw new AiError(avail.reason);
  const raw = await invoke({ mode: 'plan_week', weekStart, prompt, context: context(s) });
  const parsed = CoachResponseSchema.safeParse(raw);
  if (!parsed.success) throw new AiError('Unexpected response format.');
  return parsed.data;
}

export async function aiWeeklyReview(): Promise<WeeklyReview> {
  const s = useStore.getState();
  const avail = await aiAvailability(s);
  if (!avail.ok) throw new AiError(avail.reason);
  const raw = await invoke({ mode: 'weekly_review', context: context(s) });
  const parsed = WeeklyReviewSchema.safeParse(raw);
  if (!parsed.success) throw new AiError('Unexpected response format.');
  return parsed.data;
}
