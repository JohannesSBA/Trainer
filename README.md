# Trainer

A personal training app for **strength and running**. It plans your week, logs every set and mile, and adapts the plan to what you actually did and how you feel. Every change it suggests is previewed and approved by you before it's saved.

React Native · Expo SDK 58 · TypeScript · Expo Router · NativeWind · Zustand · TanStack Query · Supabase (optional)

Everything runs on the phone. There's no AI service, no API key and no per-use cost; Supabase is only needed for backup and sync.

---

## Status

| Area | Status |
|---|---|
| Onboarding (7 steps covering the full profile), editable later in Settings | ✅ Built; tested in browser and iOS Simulator |
| Weekly planner (splits, run types, pace zones, deloads, history-based loads) | ✅ Built & unit-tested |
| Training guardrails (≈10% weekly running cap, ≤5% load steps, no stacked hard days, pain and readiness) | ✅ Built & unit-tested |
| Pain-aware planning: severe pain removes or swaps affected sessions; moderate pain lightens them | ✅ Built & unit-tested |
| Strength logger (templates, swaps, notes, RPE, rest timer, previous performance, PRs, partial completion) | ✅ Tested in iOS Simulator |
| GPS runs (pause/resume, signal-loss handling, splits, elevation, Apple Maps route) | ✅ Tested in iOS Simulator with simulated location. Screen-off tracking needs a development build on a phone |
| Manual / treadmill runs, run history, PBs | ✅ Built & exercised |
| Weekly calendar: move, mark done/partial/skipped, rest days, add session, regenerate (keeps your edits), block days in any week | ✅ Built & tested |
| Suggestion → preview → approve/reject/untick flow (rescheduling, pain adjustments) | ✅ Built & tested |
| Progress analytics + weekly review | ✅ Built & rendered |
| Local persistence + outbox sync to Supabase | ✅ Store logic tested. **Not yet run against a live Supabase project** |
| Postgres schema, RLS, account deletion | ✅ Migrations applied and RLS verified in Postgres (PGlite) |
| Notifications, data export | ⚠️ Built; need a real device |
| Apple Health / Health Connect / Strava / Garmin | 🔜 Schema and dedupe keys ready; no integrations yet |

---

## Architecture

```
┌──────────────────────── iPhone (Expo app) ────────────────────────┐
│ Expo Router screens ── NativeWind UI                              │
│        │                                                          │
│ Zustand store (persisted, AsyncStorage) ◄── single source of truth│
│   profile · plan · workouts · runs · recovery · suggestions ·     │
│   outbox                                                          │
│        │                    │                                     │
│ src/domain (pure TS)        │ Outbox ──► sync engine ──┐          │
│   planner · guardrails ·    │                          │          │
│   pain · progression · gps ·│ TanStack Query (auth)    │          │
│   reschedule · analytics    │                          │          │
└─────────────────────────────┴──────────────────────────┼──────────┘
                                                         │ RLS-scoped REST
                                                         ▼
                                           ┌──── Supabase Postgres ────┐
                                           │ RLS on every table         │
                                           │ ON DELETE CASCADE to users │
                                           └───────────────────────────┘
```

**Key decisions and trade-offs**

- **Offline-first.** Every write goes to the local store first and is queued in an outbox. Logging never waits on the network, and the app works fully without Supabase. Sync is last-write-wins on `updated_at`. Unsynced local edits are never overwritten by a pull, and deletes are soft (`deleted_at`) so other devices see them.
- **Domain logic is pure TypeScript** (`src/domain`) with no React Native imports, so the planner and guardrails are fully unit-tested.
- **Nothing changes your plan without approval.** Rescheduling and pain adjustments produce a `Proposal`. You see a preview with a checkbox per change, guardrails clamp the numbers, and only **Approve & save** writes to the plan. "Regenerate week" rebuilds only sessions you haven't moved or edited.
- **Guardrails are code.** `reviewPlan()` caps weekly running at about 10% over your 3-week base, load steps at about 5% over your last working weight, and sets per exercise at 6. It also warns about stacked hard days, a long run over 45% of the week, missing rest days, reported pain and low readiness.
- **Pain changes the plan, not just the warnings.** With pain of 7/10 or more, sessions that load the affected area are removed or swapped (for example, no running and upper body instead of legs for a knee). At 4–6, hard runs become easy and volume drops. The app always recommends getting persistent or sharp pain checked.
- **Charts are hand-rolled SVG** (`src/ui/charts.tsx`): no chart dependency, tap to inspect, accessible.
- **Background GPS** uses `expo-task-manager` plus `startLocationUpdatesAsync` when "Always" permission is granted in a development or production build. It falls back to foreground tracking in Expo Go and on web. Fixes worse than 35 m accuracy, implied speeds over 9 m/s, and gaps longer than 30 s earn no distance.

### Project structure

```
src/
  app/                 Expo Router routes
    (tabs)/            index (Home) · plan · track · progress
    onboarding.tsx     auth.tsx · checkin.tsx · exercises.tsx
    workout/[id].tsx   active strength session
    run/live.tsx       GPS run · run/manual.tsx · run/[id].tsx
    session/[id].tsx   session/new.tsx · proposal/[id].tsx · history/[id].tsx
    settings/          index.tsx · profile.tsx
  domain/              planner, guardrails, pain, progression, reschedule, changes,
                       proposal, gps, analytics, review, units, dates
  state/               store.ts (Zustand + persist + outbox), seed.ts (demo data)
  sync/                sync.ts (push/pull), mappers.ts (local ↔ Postgres rows)
  lib/                 supabase, secure-storage, notifications, export
  features/            run-tracker, rest-timer, profile-form, actions
  ui/                  primitives, charts, fitness components, RpePicker, RouteMap(.ios)
supabase/
  migrations/          schema + RLS + exercise library seed
```

### Database

`profiles`, `fitness_profiles`, `training_goals`, `training_plans`, `scheduled_sessions`, `exercises` (built-in + custom), `workout_templates`, `workout_sessions` → `workout_exercises` → `exercise_sets`, `running_sessions` → `route_points`, `recovery_feedback`, `personal_records`, `plan_suggestions`, `integrations`.

Every user table has `user_id → auth.users ON DELETE CASCADE` and an RLS policy `user_id = auth.uid()`. `delete_my_account()` removes the auth user, which cascades to all of their data. Imported activities carry `(external_source, external_id)` unique keys, so future Apple Health or Strava imports can't duplicate runs.

`training_goals`, `training_plans` and `personal_records` are in the schema for later server-side features, but the app doesn't write to them yet. Goals live in the profile JSON, and PRs are computed from history on the device.

---

## Run it

Requirements: Node 20+, npm, and an iPhone (or Xcode's iPhone Simulator).

```bash
npm install
```

If `npm install` fails with `EACCES` in `~/.npm`, your npm cache has root-owned files. Fix it with `sudo chown -R $(id -u):$(id -g) ~/.npm`.

### Option A: Expo Go (quickest, about 2 minutes)

1. Install **Expo Go** from the App Store. It must support SDK 58.
2. Run `npx expo start --go` and scan the QR code with the iPhone camera. The `--go` flag is needed because the project also includes `expo-dev-client`. Your phone and Mac must be on the same Wi-Fi; otherwise add `--tunnel`.
3. Tap **Explore with demo data** to see six weeks of realistic training, or **Set up my plan**.

For the iPhone Simulator, run `npx expo start --ios --go`.

In Expo Go everything works except **screen-off GPS**: runs track while the app is open. The app only runs while the `expo start` command is running.

### Option B: install as a real app

- **Free Apple ID (renew every 7 days):** plug in the iPhone, enable Developer Mode on it (Settings → Privacy & Security), add your Apple ID in Xcode → Settings → Accounts, then run:
  ```bash
  npx expo run:ios --device --configuration Release
  ```
  Afterwards, trust your developer profile on the phone (Settings → General → VPN & Device Management).
- **Apple Developer account ($99/yr), for permanent installs and sharing:** build with EAS and distribute through TestFlight.
  ```bash
  npx eas-cli@latest login
  npx eas-cli@latest build --profile production --platform ios
  npx eas-cli@latest submit --platform ios
  ```

On first run, allow **Location → Always** so GPS keeps recording with the screen locked.

### Web preview

`npx expo start --web` runs the app in a browser for quick UI checks. GPS, haptics and notifications are limited there.

---

## Configure Supabase (optional, for backup and sync)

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

---

## Develop

```bash
npm run typecheck     # tsc --noEmit
npm run lint          # expo lint (incl. React Compiler rules)
npm test              # Jest (runs in America/Chicago to catch timezone bugs)
npm run check         # all of the above
```

### What was verified

- `tsc`, `expo lint` and 44 Jest tests pass. The tests cover the planner, guardrails, pain adaptation, progression, rescheduling across weeks, GPS filtering and splits, PRs, store flows, sync merge and the v1 → v2 storage migration.
- Tested in the iOS Simulator through Expo Go: onboarding, plan, moving sessions, the strength logger (sets, RPE, rest timer, partial finish, PR detection), a recovery check-in with pain, and a GPS run with simulated location (pause/resume, route map, summary).
- After the AI coach was removed, the web build was re-tested in headless Chrome at iPhone size: onboarding, weekly review empty state, miles in run instructions, the pain check-in → adjust plan → approve flow, and manual run logging.
- Both migrations apply cleanly in Postgres (PGlite). RLS isolation, rejection of invalid values and full cascade on `delete_my_account()` were checked there.

### Not yet verified

These need a real device or real credentials: background GPS with the screen locked, notifications, the share sheet, and sync against a hosted Supabase project.

## Safety

Trainer gives training suggestions, not medical advice. If a check-in reports pain, the plan steers around the affected area. At 7/10 or more it stops prescribing training that loads it, and it recommends professional care for sharp, worsening or persistent pain. Load and mileage increases never exceed the guardrail limits, and nothing is saved without your approval.
