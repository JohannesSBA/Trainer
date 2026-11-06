# Trainer

An AI-assisted personal training app for **strength + running**. It plans your week, logs every set and kilometer, adapts the plan to what you actually did, and lets a coach (Claude, via your own backend) suggest changes that you approve before anything is saved.

React Native · Expo SDK 58 · TypeScript · Expo Router · NativeWind · Zustand · TanStack Query · Supabase · Anthropic API

---

## Status

| Area | Status |
|---|---|
| Onboarding (7 steps covering every profile field in the spec), editable later in Settings | ✅ Built & exercised in browser |
| Deterministic weekly planner (splits, run types, pace zones, deloads, history-based loads) | ✅ Built & unit-tested |
| Training guardrails (≈10% run cap, ≤5% load steps, no stacked hard days, pain/readiness) | ✅ Built & unit-tested |
| Strength logger (templates, swap, notes, RPE, rest timer, previous performance, PRs, partial completion) | ✅ Built & exercised in browser |
| Manual / treadmill run logging, run history, splits, PBs | ✅ Built & exercised in browser |
| Weekly calendar: move (long-press → tap day), mark done/partial/skipped, rest days, add session, regenerate, block days | ✅ Built (move/regenerate exercised) |
| Proposal → preview → approve/reject/untick flow (shared by AI and planner) | ✅ Built, tested, exercised |
| Offline coach (works with no API key) | ✅ Built & exercised |
| Progress analytics (volume, e1RM, muscle split, km, pace, adherence, readiness) + weekly review | ✅ Built & rendered |
| Local persistence + outbox sync to Supabase (last-write-wins, soft deletes) | ✅ Built; store logic tested. **Not run against a live Supabase project** |
| Postgres schema, RLS, account deletion | ✅ Migrations applied and RLS verified in Postgres (PGlite) |
| Claude Edge Function (auth, rate limits, budget, cache, structured output, validation) | ✅ Built; `deno check` passes and boot/auth smoke-tested. **Not called with a real API key** |
| GPS run tracking (background task, pause/resume, signal-loss handling, splits, elevation) | ⚠️ Built; GPS math is unit-tested, but **needs a real iPhone to verify** |
| Route maps (Apple Maps on iOS, SVG elsewhere) | ⚠️ SVG verified; Apple Maps needs a device |
| Notifications (daily, key runs, optional evening nudge, weekly review) | ⚠️ Built; needs a device |
| Data export (JSON + CSV) | ⚠️ Built; share sheet needs a device |
| Apple Health / Health Connect / Strava / Garmin | 🔜 Schema and dedupe keys ready; no integrations yet |

---

## Architecture

```
┌──────────────────────── iPhone (Expo app) ────────────────────────┐
│ Expo Router screens ── NativeWind UI                              │
│        │                                                          │
│ Zustand store (persisted, AsyncStorage) ◄── single source of truth│
│   profile · plan · workouts · runs · recovery · coach · outbox    │
│        │                    │                                     │
│ src/domain (pure TS)        │ Outbox ──► sync engine ──┐          │
│   planner · guardrails ·    │                          │          │
│   progression · gps ·       │ TanStack Query (auth,    │          │
│   reschedule · analytics    │  server usage)           │          │
└────────┼────────────────────┴──────────────────────────┼──────────┘
         │ compact JSON context                          │ RLS-scoped REST
         ▼                                               ▼
┌──── Supabase Edge Function `coach` ────┐   ┌──── Supabase Postgres ────┐
│ verify user JWT · rate limit · budget  │   │ 20 tables · RLS on all     │
│ cache · Anthropic SDK · Zod validation │   │ ON DELETE CASCADE to users │
│ ANTHROPIC_API_KEY lives only here      │   └───────────────────────────┘
└────────────────────────────────────────┘
```

**Key decisions and trade-offs**

- **Offline-first.** Every write goes to the local store first and is queued in an outbox. Logging never waits on the network, and the app works fully without Supabase. Sync is last-write-wins on `updated_at`. Unsynced local edits are never overwritten by a pull, and deletes are soft (`deleted_at`) so other devices see them. This is simpler than CRDTs and fits a single user editing from one or two devices.
- **Domain logic is pure TypeScript** (`src/domain`), with no React Native imports. The same planner and guardrails run in the app, in Jest and, for the AI contract, in the Edge Function.
- **The AI can never write to the database directly.** Claude answers through Anthropic's structured output (`output_config.format`), using a JSON schema generated from Zod (`src/domain/ai-schemas.ts`). The server validates that output, and the app validates it again. Unknown exercise IDs are dropped, guardrails clamp the numbers, and you see a preview with per-change checkboxes. Only **Approve & save** changes your plan.
- **The client builds the coach context.** The device holds the freshest data (offline logs may not be synced yet), so the app sends a compact (~2–6k token) summary: profile, hard limits, allowed exercise IDs, the plan with session IDs, and recent sessions and check-ins. The server caps the size.
- **Guardrails are code, not prompt.** The prompt tells Claude the rules, and `reviewPlan()` enforces them anyway: weekly running is capped at ~10% over your 3-week base, load steps at ~5% over your last working weight, and sets per exercise at 6. Stacked hard days, a long run over 45% of the week, missing rest days, reported pain and low readiness all raise warnings.
- **Charts are hand-rolled SVG** (`src/ui/charts.tsx`) instead of a chart library. That's less dependency risk on SDK 58, and they're tap-to-inspect and accessible.
- **Background GPS** uses `expo-task-manager` plus `startLocationUpdatesAsync` when "Always" permission is granted in a development or production build. It falls back to foreground tracking in Expo Go and on web. Points beyond 35 m accuracy, implied speeds over 9 m/s, and gaps of more than 30 s earn no distance.

### Project structure

```
src/
  app/                 Expo Router routes
    (tabs)/            index (Home) · plan · track · progress · coach
    onboarding.tsx     auth.tsx · checkin.tsx · exercises.tsx
    workout/[id].tsx   active strength session
    run/live.tsx       GPS run · run/manual.tsx · run/[id].tsx
    session/[id].tsx   session/new.tsx · proposal/[id].tsx · history/[id].tsx
    settings/          index.tsx · profile.tsx
  domain/              planner, guardrails, progression, reschedule, gps, analytics,
                       ai-schemas (Zod contract), coach-context, review, units, dates
  state/               store.ts (Zustand + persist + outbox), seed.ts (demo data)
  sync/                sync.ts (push/pull), mappers.ts (local ↔ Postgres rows)
  lib/                 supabase, secure-storage, ai, offline-coach, notifications, export
  features/            run-tracker, rest-timer, profile-form, actions
  ui/                  primitives, charts, fitness components, RouteMap(.ios)
supabase/
  migrations/          schema + RLS + exercise library seed
  functions/coach/     Edge Function (Deno) + deno.json import map
  functions/_shared/   prompts + ai-schemas (copied from src/domain by `npm run sync:shared`)
```

### Database

`profiles`, `fitness_profiles`, `training_goals`, `training_plans`, `scheduled_sessions`, `exercises` (built-in + custom), `workout_templates`, `workout_sessions` → `workout_exercises` → `exercise_sets`, `running_sessions` → `route_points`, `recovery_feedback`, `personal_records`, `ai_conversations`, `ai_messages`, `ai_recommendations`, `ai_usage` (server-written), `ai_cache` (server-only), `integrations`.

Every user table has `user_id → auth.users ON DELETE CASCADE` and an RLS policy `user_id = auth.uid()`. `delete_my_account()` removes the auth user, which cascades to all of their data. Imported activities carry `(external_source, external_id)` unique keys, so future Apple Health or Strava imports can't duplicate runs.

`training_goals`, `training_plans`, `personal_records` and `ai_conversations` are in the schema for server-side features, but the app doesn't write to them yet. Goals live in the profile JSON, and PRs are computed from history on the device.

---

## Run it

Requirements: Node 20+, npm, and an iPhone.

```bash
npm install
npx expo start
```

### Option A: Expo Go (quickest look, about 2 minutes)

1. Install **Expo Go** from the App Store. It must support SDK 58.
2. Run `npx expo start` and scan the QR code with the iPhone camera. Your phone and computer need to be on the same Wi-Fi (or use `npx expo start --tunnel`).
3. Tap **Explore with demo data** to see six weeks of realistic training, or **Set up my plan**.

In Expo Go, everything works except **screen-off GPS**: runs track while the app is open.

### Option B: development build (full features, recommended)

You need this for background GPS while the screen is locked and for reliable notifications.

- **With a Mac and Xcode:** connect the iPhone and run `npx expo run:ios --device`. A free Apple ID works; the app expires after 7 days.
- **Without a Mac:** use EAS. This needs an Apple Developer account ($99/yr) to install on a device.
  ```bash
  npx eas-cli@latest login
  npx eas-cli@latest build --profile development --platform ios
  ```
  Install the build from the link EAS gives you, then run `npx expo start --dev-client`.

On first run, allow **Location → Always** so GPS keeps recording with the screen locked.

### Web preview

`npx expo start --web` runs the app in a browser for quick UI checks. GPS, haptics and notifications are limited there.

---

## Configure Supabase (optional, for sync and the AI coach)

1. Create a project at [supabase.com](https://supabase.com).
2. Link it and apply the schema:
   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase db push          # applies supabase/migrations/*
   ```
3. **Authentication → Providers → Email**: keep it enabled. Turning "Confirm email" off speeds up testing.
4. Copy `.env.example` to `.env.local`, then fill in **Project URL** and the **publishable key** (Settings → API). Restart `npx expo start`.
5. In the app: **Settings → Sign in or create account**. Local data uploads on first sign-in (demo data does not).

## Configure the Anthropic API (optional, for the AI coach)

A Claude.ai subscription (Pro or Max) **does not** include API access. The coach uses a separately billed API key.

1. Create a key at [console.anthropic.com](https://console.anthropic.com) and add credits.
2. Store it as a server-side secret and deploy the function:
   ```bash
   npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
   # optional:
   npx supabase secrets set ANTHROPIC_MODEL=claude-sonnet-5-5 AI_DAILY_REQUEST_LIMIT=60 AI_MONTHLY_TOKEN_LIMIT=2000000
   npx supabase functions deploy coach
   ```
3. Sign in to the app. The Coach tab shows **AI coach connected**.

**Cost controls:** the server enforces 6 requests per minute, a daily request cap and a 30-day token budget per user, all logged in `ai_usage`. Plans and reviews are cached for 12 hours, and the system prompt is marked for prompt caching. Settings has device-side daily and monthly caps and shows usage. When any limit is hit, the app falls back to the offline coach and the built-in planner instead of failing.

**Without a key**, everything still works. The deterministic planner builds and rebuilds weeks, the offline coach handles "what should I train today", "I can't train Thursday or Friday", "I only have 30 minutes", "I'm exhausted" and "plan next week", and you can edit all plans by hand.

---

## Develop

```bash
npm run typecheck     # tsc --noEmit
npm run lint          # expo lint (incl. React Compiler rules)
npm test              # Jest (runs in America/Chicago to catch timezone bugs)
npm run check         # all of the above + verifies the Edge Function's schema copy is current
npm run sync:shared   # after editing src/domain/ai-schemas.ts
```

### What was verified in this build

- `tsc`, `expo lint` and the Jest suite (36 tests: planner, guardrails, progression, reschedule, GPS filtering and splits, PRs, AI-schema validation, store flows, sync merge) all pass.
- The Metro web bundle builds. In headless Chrome at iPhone size I drove onboarding → plan → live workout (sets, rest timer, finish, PR detection) → offline coach reschedule → proposal approval → manual run → progress, with no runtime errors.
- Both migrations apply cleanly in Postgres (PGlite). RLS isolation, spoofed-insert rejection, server-only tables and full cascade on `delete_my_account()` were checked there.
- The Edge Function passes `deno check`, boots, and rejects unauthenticated calls.

### Not yet verified

These need a real device or real credentials: on-device GPS and background tracking, Apple Maps rendering, notifications, the share sheet, sync against a hosted Supabase project, and live Claude responses.

## Safety

Trainer gives coaching suggestions, not medical advice. If a check-in reports pain of 7/10 or more, or a coach message mentions chest pain, dizziness, numbness or an injury, the app stops prescribing training through it, offers to clear the session, and recommends professional care. AI suggestions never raise training load beyond the guardrail limits, and nothing is saved without your approval.
