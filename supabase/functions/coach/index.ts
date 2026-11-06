// Trainer AI coach — Supabase Edge Function (Deno).
//
//  POST /functions/v1/coach
//  Authorization: Bearer <user access token>
//  { mode: 'chat' | 'plan_week' | 'weekly_review', context, messages?, weekStart? }
//
// The Anthropic key lives only in Edge Function secrets (ANTHROPIC_API_KEY).
// Every response is JSON validated against the shared Zod schemas.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { createClient } from '@supabase/supabase-js';

import { CoachResponseSchema, WeeklyReviewSchema } from '../_shared/ai-schemas.ts';
import { COACH_SYSTEM, PLAN_SYSTEM, REVIEW_SYSTEM } from '../_shared/prompts.ts';

const MODEL = Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-sonnet-5-5';
const DAILY_REQUESTS = Number(Deno.env.get('AI_DAILY_REQUEST_LIMIT') ?? 60);
const MONTHLY_TOKENS = Number(Deno.env.get('AI_MONTHLY_TOKEN_LIMIT') ?? 2_000_000);
const BURST_PER_MINUTE = 6;
const MAX_CONTEXT_CHARS = 40_000;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

type Mode = 'chat' | 'plan_week' | 'weekly_review';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  // ── auth ────────────────────────────────────────────────────────────────
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'unauthorized' }, 401);
  const { data: auth, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !auth.user) return json({ error: 'unauthorized' }, 401);
  const userId = auth.user.id;

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ error: 'ai_not_configured', message: 'ANTHROPIC_API_KEY is not set on the server.' }, 503);

  // ── input ───────────────────────────────────────────────────────────────
  let body: { mode?: Mode; context?: unknown; messages?: { role: 'user' | 'assistant'; text: string }[]; weekStart?: string; prompt?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  const mode: Mode = body.mode ?? 'chat';
  if (!['chat', 'plan_week', 'weekly_review'].includes(mode)) return json({ error: 'bad_mode' }, 400);
  const contextStr = JSON.stringify(body.context ?? {});
  if (contextStr.length > MAX_CONTEXT_CHARS) return json({ error: 'context_too_large' }, 413);
  const history = (body.messages ?? [])
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.text.slice(0, 2000) }));
  if (mode === 'chat' && (!history.length || history[history.length - 1].role !== 'user')) {
    return json({ error: 'bad_request', message: 'Last message must be from the user.' }, 400);
  }

  // ── rate limits & budget ────────────────────────────────────────────────
  const now = Date.now();
  const since = (ms: number) => new Date(now - ms).toISOString();
  const [{ count: minuteCount }, { count: dayCount }, { data: monthRows }] = await Promise.all([
    admin.from('ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('cached', false).gte('created_at', since(60_000)),
    admin.from('ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('cached', false).gte('created_at', since(86_400_000)),
    admin.from('ai_usage').select('input_tokens, output_tokens').eq('user_id', userId).gte('created_at', since(30 * 86_400_000)),
  ]);
  if ((minuteCount ?? 0) >= BURST_PER_MINUTE) return json({ error: 'rate_limited', message: 'Too many requests — try again in a minute.' }, 429);
  if ((dayCount ?? 0) >= DAILY_REQUESTS) return json({ error: 'daily_limit', message: 'Daily AI limit reached. Planning still works offline.' }, 429);
  const monthTokens = (monthRows ?? []).reduce((a, r) => a + (r.input_tokens ?? 0) + (r.output_tokens ?? 0), 0);
  if (monthTokens >= MONTHLY_TOKENS) return json({ error: 'budget_exceeded', message: 'Monthly AI token budget reached.' }, 429);

  // ── cache (plans and reviews only; chat is always fresh) ────────────────
  const cacheKey = mode === 'chat' ? undefined : await sha256(`${mode}|${MODEL}|${body.weekStart ?? ''}|${contextStr}`);
  if (cacheKey) {
    const { data: hit } = await admin.from('ai_cache').select('response, created_at').eq('user_id', userId).eq('key', cacheKey).maybeSingle();
    if (hit && now - Date.parse(hit.created_at) < CACHE_TTL_MS) {
      await admin.from('ai_usage').insert({ user_id: userId, endpoint: mode, model: MODEL, cached: true });
      return json({ ...hit.response, cached: true });
    }
  }

  // ── call Claude ─────────────────────────────────────────────────────────
  const schema = mode === 'weekly_review' ? WeeklyReviewSchema : CoachResponseSchema;
  const system = mode === 'chat' ? COACH_SYSTEM : mode === 'plan_week' ? PLAN_SYSTEM : REVIEW_SYSTEM;
  const contextBlock = `<context>\n${contextStr}\n</context>`;
  const messages =
    mode === 'chat'
      ? [{ role: 'user' as const, content: contextBlock }, { role: 'assistant' as const, content: 'Context received.' }, ...history]
      : [{ role: 'user' as const, content: `${contextBlock}\n\n${mode === 'plan_week' ? `Plan the week starting ${body.weekStart}. ${body.prompt ?? ''}` : 'Write the weekly review for the week that just ended.'}` }];

  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 60_000 });
  let raw: unknown;
  let usage = { input_tokens: 0, output_tokens: 0 };
  try {
    const msg = await client.messages.create({
      model: MODEL,
      max_tokens: mode === 'plan_week' ? 6000 : 2500,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages,
      output_config: { format: zodOutputFormat(schema) },
    });
    usage = { input_tokens: msg.usage.input_tokens, output_tokens: msg.usage.output_tokens };
    const text = msg.content.find((c) => c.type === 'text');
    raw = text && 'text' in text ? JSON.parse(text.text) : undefined;
  } catch (e) {
    const status = e instanceof Anthropic.APIError ? e.status : undefined;
    console.error('anthropic_error', status, e instanceof Error ? e.message : e);
    return json({ error: 'upstream_error', message: status === 429 ? 'The AI service is busy. Try again shortly.' : 'The AI coach is unavailable right now.' }, 502);
  } finally {
    // Record usage even when parsing fails — tokens were spent.
    if (usage.input_tokens || usage.output_tokens) {
      await admin.from('ai_usage').insert({ user_id: userId, endpoint: mode, model: MODEL, input_tokens: usage.input_tokens, output_tokens: usage.output_tokens });
    }
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    console.error('schema_error', JSON.stringify(parsed.error.issues).slice(0, 2000));
    return json({ error: 'invalid_ai_output', message: 'The coach returned something unexpected. Please try again.' }, 502);
  }

  const result = { data: parsed.data, usage, model: MODEL };
  if (cacheKey) await admin.from('ai_cache').upsert({ user_id: userId, key: cacheKey, response: result, created_at: new Date().toISOString() });
  return json(result);
});
