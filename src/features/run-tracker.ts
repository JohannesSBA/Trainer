// GPS run recorder.
// - Background tracking via expo-task-manager when "Always" permission is
//   granted and the native build supports it (development/production builds).
// - Falls back to foreground watchPositionAsync (Expo Go, web, or permission
//   limited to "While Using").
// - State is persisted so a run survives the JS context being killed.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { acceptPoint, computeSplits, currentPace, elevationGainM, filterTrack } from '@/domain/gps';
import type { RoutePoint, RunType, Split, Units } from '@/domain/types';

export const LOCATION_TASK = 'trainer-run-location';

type Status = 'idle' | 'running' | 'paused';

interface TrackerState {
  status: Status;
  mode?: 'background' | 'foreground';
  sessionId?: string;
  runType: RunType;
  startedAt?: number;
  points: RoutePoint[];
  meters: number;
  pausedRanges: [number, number][];
  pauseStart?: number;
  lastFixAt?: number;
  lastAccuracy?: number;
  error?: string;
  append: (pts: RoutePoint[]) => void;
  reset: () => void;
}

export const useRunTracker = create<TrackerState>()(
  persist(
    (set, get) => ({
      status: 'idle',
      runType: 'easy',
      points: [],
      meters: 0,
      pausedRanges: [],
      append: (pts) => {
        const s = get();
        if (s.status !== 'running' || !pts.length) return;
        let { points, meters } = s;
        let lastFixAt = s.lastFixAt;
        let lastAccuracy = s.lastAccuracy;
        for (const p of pts) {
          lastFixAt = p.t;
          lastAccuracy = p.acc;
          const prev = points[points.length - 1];
          // Never bridge a pause with distance.
          const afterPause = prev && s.pausedRanges.some(([a, b]) => prev.t <= a && p.t >= b);
          const r = acceptPoint(afterPause ? undefined : prev, p);
          if (r.ok) {
            points = [...points, p];
            meters += r.meters;
          }
        }
        set({ points, meters, lastFixAt, lastAccuracy });
      },
      reset: () => set({ status: 'idle', mode: undefined, sessionId: undefined, startedAt: undefined, points: [], meters: 0, pausedRanges: [], pauseStart: undefined, lastFixAt: undefined, lastAccuracy: undefined, error: undefined }),
    }),
    {
      name: 'trainer-live-run',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ append: _a, reset: _r, ...rest }) => rest,
    },
  ),
);

const toPoint = (l: Location.LocationObject): RoutePoint => ({
  lat: l.coords.latitude,
  lng: l.coords.longitude,
  alt: l.coords.altitude ?? undefined,
  acc: l.coords.accuracy ?? undefined,
  t: l.timestamp,
});

// Must be defined at module scope so it is registered on cold start.
if (Platform.OS !== 'web') {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
    if (error || !data?.locations?.length) return;
    // The persisted store may not be hydrated if the OS relaunched us headless.
    if (!useRunTracker.persist.hasHydrated()) await useRunTracker.persist.rehydrate();
    useRunTracker.getState().append(data.locations.map(toPoint));
  });
}

let fgSub: Location.LocationSubscription | undefined;

export async function startTracking(opts: { sessionId?: string; runType: RunType }): Promise<{ ok: boolean; message?: string }> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return { ok: false, message: 'Location permission is needed to track a run. You can still log it manually.' };
  if (!(await Location.hasServicesEnabledAsync().catch(() => true))) return { ok: false, message: 'Location services are turned off.' };

  useRunTracker.getState().reset();
  useRunTracker.setState({ status: 'running', sessionId: opts.sessionId, runType: opts.runType, startedAt: Date.now() });

  let mode: 'background' | 'foreground' = 'foreground';
  if (Platform.OS !== 'web') {
    try {
      const bg = await Location.requestBackgroundPermissionsAsync();
      if (bg.status === 'granted' && (await TaskManager.isAvailableAsync())) {
        await Location.startLocationUpdatesAsync(LOCATION_TASK, {
          accuracy: Location.Accuracy.BestForNavigation,
          distanceInterval: 5,
          timeInterval: 2000,
          activityType: Location.ActivityType.Fitness,
          pausesUpdatesAutomatically: false,
          showsBackgroundLocationIndicator: true,
          foregroundService: { notificationTitle: 'Run in progress', notificationBody: 'Trainer is recording your route.', notificationColor: '#FF7A45' },
        });
        mode = 'background';
      }
    } catch {
      mode = 'foreground'; // Expo Go or missing native config.
    }
  }
  if (mode === 'foreground') {
    fgSub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 3, timeInterval: 2000 }, (l) => useRunTracker.getState().append([toPoint(l)]));
  }
  useRunTracker.setState({ mode });
  return { ok: true, message: mode === 'foreground' ? 'Tracking while the app is open. Use a development build with "Always" location for screen-off tracking.' : undefined };
}

export function pauseTracking() {
  const s = useRunTracker.getState();
  if (s.status === 'running') useRunTracker.setState({ status: 'paused', pauseStart: Date.now() });
}

export function resumeTracking() {
  const s = useRunTracker.getState();
  if (s.status !== 'paused' || !s.pauseStart) return;
  useRunTracker.setState({ status: 'running', pausedRanges: [...s.pausedRanges, [s.pauseStart, Date.now()]], pauseStart: undefined });
}

async function stopUpdates() {
  fgSub?.remove();
  fgSub = undefined;
  if (Platform.OS !== 'web') {
    try {
      if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
    } catch {}
  }
}

/** Reattach after an app restart mid-run (foreground mode loses its subscription). */
export async function reattachIfNeeded() {
  const s = useRunTracker.getState();
  if (s.status === 'idle' || fgSub) return;
  if (s.mode === 'background' && Platform.OS !== 'web') {
    const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
    if (running) return;
  }
  fgSub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 3, timeInterval: 2000 }, (l) => useRunTracker.getState().append([toPoint(l)])).catch(() => undefined);
  useRunTracker.setState({ mode: 'foreground' });
}

export interface RunSummary {
  startedAt: string;
  durationSec: number;
  distanceKm: number;
  route: RoutePoint[];
  splits: Split[];
  elevationGainM?: number;
  sessionId?: string;
  runType: RunType;
}

export function movingSeconds(s: Pick<TrackerState, 'startedAt' | 'pausedRanges' | 'pauseStart' | 'status'>, now = Date.now()) {
  if (!s.startedAt) return 0;
  const paused = s.pausedRanges.reduce((a, [x, y]) => a + (y - x), 0) + (s.status === 'paused' && s.pauseStart ? now - s.pauseStart : 0);
  return Math.max(0, (now - s.startedAt - paused) / 1000);
}

export async function stopTracking(units: Units): Promise<RunSummary | undefined> {
  await stopUpdates();
  const s = useRunTracker.getState();
  if (!s.startedAt) return undefined;
  const end = s.status === 'paused' && s.pauseStart ? s.pauseStart : Date.now();
  const ranges = s.pausedRanges;
  const { points } = filterTrack(s.points);
  const summary: RunSummary = {
    startedAt: new Date(s.startedAt).toISOString(),
    durationSec: Math.round(movingSeconds({ ...s, status: 'running' }, end)),
    distanceKm: s.meters / 1000,
    route: points,
    splits: computeSplits(points, units, ranges),
    elevationGainM: elevationGainM(points),
    sessionId: s.sessionId,
    runType: s.runType,
  };
  useRunTracker.setState({ status: 'idle' });
  return summary;
}

export async function cancelTracking() {
  await stopUpdates();
  useRunTracker.getState().reset();
}

export const livePace = (pts: RoutePoint[]) => currentPace(pts);
