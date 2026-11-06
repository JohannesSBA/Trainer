import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RUN_TITLE } from '@/domain/planner';
import type { RunType } from '@/domain/types';
import { estimateRunCalories, formatDistance, formatDuration, formatPace, kmToDisplay, distLabel, paceRange } from '@/domain/units';
import { cancelTracking, livePace, movingSeconds, pauseTracking, reattachIfNeeded, resumeTracking, startTracking, stopTracking, useRunTracker, type RunSummary } from '@/features/run-tracker';
import { useStore } from '@/state/store';
import { RouteMap } from '@/ui/RouteMap';
import { Banner, Button, Chip, IconButton, Row, success, tap } from '@/ui/primitives';
import { C } from '@/ui/theme';

/** Current time, refreshed every second while active. */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export default function LiveRun() {
  const { sessionId } = useLocalSearchParams<{ sessionId?: string }>();
  const session = useStore((s) => s.sessions.find((x) => x.id === sessionId));
  const units = useStore((s) => s.profile?.units ?? 'metric');
  const tracker = useRunTracker();
  const [runType, setRunType] = useState<RunType>(session?.run?.runType ?? 'easy');
  const [notice, setNotice] = useState<string | undefined>();
  const [summary, setSummary] = useState<RunSummary | undefined>();
  const [starting, setStarting] = useState(false);
  const now = useNow(tracker.status !== 'idle');

  useEffect(() => {
    void reattachIfNeeded();
  }, []);

  const elapsed = movingSeconds(tracker, now);
  const km = tracker.meters / 1000;
  const avg = km > 0.05 ? elapsed / km : undefined;
  const cur = livePace(tracker.points);
  const stale = tracker.status === 'running' && (!tracker.lastFixAt || now - tracker.lastFixAt > 15000);
  const weak = tracker.lastAccuracy !== undefined && tracker.lastAccuracy > 30;

  if (summary) return <PostRun summary={summary} units={units} onDone={() => setSummary(undefined)} />;

  const start = async () => {
    setStarting(true);
    const r = await startTracking({ sessionId, runType });
    setStarting(false);
    setNotice(r.message);
    if (r.ok) success();
  };

  const stop = () => {
    const go = async () => {
      const s = await stopTracking(units);
      if (s) setSummary(s);
    };
    if (Platform.OS === 'web') return void go();
    Alert.alert('Finish run?', undefined, [{ text: 'Keep running', style: 'cancel' }, { text: 'Finish', onPress: () => void go() }]);
  };

  const close = () => {
    if (tracker.status === 'idle') return router.back();
    const go = async () => { await cancelTracking(); router.back(); };
    if (Platform.OS === 'web') return void go();
    Alert.alert('Discard this run?', 'The recording will be deleted.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: () => void go() }]);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: C.bg }}>
      <Row className="justify-between px-4 pt-1">
        <IconButton icon={tracker.status === 'idle' ? 'close' : 'trash-outline'} label={tracker.status === 'idle' ? 'Close' : 'Discard run'} onPress={close} />
        <Text className="text-[15px] font-semibold text-ink">{session?.title ?? RUN_TITLE[tracker.status === 'idle' ? runType : tracker.runType]}</Text>
        <View className="w-11" />
      </Row>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 24 }}>
        {tracker.status === 'idle' ? (
          <>
            {session?.run ? (
              <View className="mb-4 rounded-3xl border border-run/40 bg-card p-4">
                <Text className="text-[12px] uppercase tracking-wider text-run">Today’s target</Text>
                <Text className="mt-1 text-[22px] font-bold text-ink">{session.run.distanceKm ? formatDistance(session.run.distanceKm, units, 1) : `${session.run.durationMin} min`} · {paceRange(session.run.paceMinSecPerKm, session.run.paceMaxSecPerKm, units) ?? 'by feel'}</Text>
                {session.run.warmup ? <Text className="mt-2 text-[14px] text-muted">Warm-up: {session.run.warmup}</Text> : null}
                {session.run.structure.map((x, i) => <Text key={i} className="mt-1 text-[14px] text-ink">• {x}</Text>)}
                {session.run.cooldown ? <Text className="mt-1 text-[14px] text-muted">Cool-down: {session.run.cooldown}</Text> : null}
              </View>
            ) : (
              <View className="mb-4 flex-row flex-wrap">
                {(Object.keys(RUN_TITLE) as RunType[]).map((t) => <Chip key={t} label={RUN_TITLE[t]} color={C.run} selected={runType === t} onPress={() => setRunType(t)} />)}
              </View>
            )}
            <RouteMap points={[]} height={200} />
            <Text className="mt-4 text-center text-[13px] leading-5 text-muted">Keep the app open for best accuracy. With “Always” location access in a development build, tracking continues with the screen locked.</Text>
            <Button label="Log a treadmill or past run instead" variant="ghost" onPress={() => router.replace({ pathname: '/run/manual', params: sessionId ? { sessionId } : {} })} className="mt-3" />
          </>
        ) : (
          <>
            {notice ? <Banner text={notice} /> : null}
            {stale ? <Banner tone="warn" text="Searching for GPS signal… distance resumes when the signal returns." icon="cellular-outline" /> : weak ? <Banner tone="warn" text="GPS accuracy is low here; noisy points are being filtered out." /> : null}
            <View className="items-center py-4">
              <Text style={{ fontVariant: ['tabular-nums'] }} className="text-[72px] font-bold leading-[78px] tracking-tighter text-ink" accessibilityLabel={`Distance ${kmToDisplay(km, units).toFixed(2)} ${distLabel(units)}`}>{kmToDisplay(km, units).toFixed(2)}</Text>
              <Text className="text-[15px] font-semibold uppercase tracking-widest text-muted">{units === 'metric' ? 'Kilometers' : 'Miles'}</Text>
            </View>
            <Row className="mb-5 justify-around">
              <Metric label="Time" value={formatDuration(elapsed)} />
              <Metric label="Pace" value={formatPace(tracker.status === 'paused' ? undefined : cur, units, false)} />
              <Metric label="Avg" value={formatPace(avg, units, false)} />
            </Row>
            <RouteMap points={tracker.points} height={240} live />
            {tracker.status === 'paused' ? <Text className="mt-3 text-center text-[15px] font-semibold text-warn">Paused</Text> : null}
          </>
        )}
      </ScrollView>

      <View className="px-5 pb-3">
        {tracker.status === 'idle' ? (
          <Button label="Start" icon="play" size="lg" variant="run" loading={starting} onPress={start} />
        ) : (
          <Row className="gap-3">
            {tracker.status === 'running' ? (
              <Button label="Pause" icon="pause" size="lg" variant="secondary" className="flex-1" onPress={pauseTracking} />
            ) : (
              <Button label="Resume" icon="play" size="lg" variant="run" className="flex-1" onPress={resumeTracking} />
            )}
            <Button label="Finish" icon="stop" size="lg" variant="danger" className="flex-1" onPress={stop} />
          </Row>
        )}
      </View>
    </SafeAreaView>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View className="items-center">
      <Text style={{ fontVariant: ['tabular-nums'] }} className="text-[28px] font-bold text-ink">{value}</Text>
      <Text className="text-[12px] font-semibold uppercase tracking-wider text-muted">{label}</Text>
    </View>
  );
}

function PostRun({ summary, units, onDone }: { summary: RunSummary; units: 'metric' | 'imperial'; onDone: () => void }) {
  const weight = useStore((s) => s.profile?.weightKg);
  const [rpe, setRpe] = useState<number | undefined>();
  const [notes, setNotes] = useState('');
  const save = () => {
    const id = useStore.getState().saveRun({
      scheduledSessionId: summary.sessionId,
      runType: summary.runType,
      startedAt: summary.startedAt,
      durationSec: summary.durationSec,
      distanceKm: Math.round(summary.distanceKm * 1000) / 1000,
      elevationGainM: summary.elevationGainM,
      source: 'gps',
      route: summary.route,
      splits: summary.splits,
      rpe,
      notes: notes.trim() || undefined,
      caloriesEst: estimateRunCalories(summary.distanceKm, weight),
    });
    useRunTracker.getState().reset();
    success();
    onDone();
    router.replace(`/run/${id}`);
  };
  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: 20 }}>
        <Text className="text-[13px] font-semibold uppercase tracking-widest text-run">Run complete</Text>
        <Text className="mt-1 text-[40px] font-bold tracking-tight text-ink">{formatDistance(summary.distanceKm, units)}</Text>
        <Text className="mb-4 text-[16px] text-muted">{formatDuration(summary.durationSec)} · {formatPace(summary.distanceKm > 0 ? summary.durationSec / summary.distanceKm : undefined, units)}</Text>
        <RouteMap points={summary.route} height={200} />
        {summary.distanceKm < 0.1 ? <Banner tone="warn" text="Very little distance was recorded. If GPS dropped out, you can save and edit, or log it manually." /> : null}
        <Text className="mb-2 mt-5 text-[15px] font-medium text-ink">How hard did it feel? (RPE 1–10)</Text>
        <View className="flex-row flex-wrap gap-2">
          {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <Pressable key={n} onPress={() => { tap(); setRpe(n); }} accessibilityRole="button" accessibilityState={{ selected: rpe === n }} className={`h-11 w-11 items-center justify-center rounded-xl ${rpe === n ? 'bg-run' : 'bg-elevated'}`}>
              <Text className={`font-bold ${rpe === n ? 'text-bg' : 'text-ink'}`}>{n}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput value={notes} onChangeText={setNotes} placeholder="Notes — how did it go?" placeholderTextColor={C.faint} multiline className="mt-4 min-h-[80px] rounded-2xl border border-line bg-elevated p-4 text-[15px] text-ink" />
        <View className="mt-6 gap-2.5">
          <Button label="Save run" size="lg" variant="run" icon="checkmark" onPress={save} />
          <Button label="Discard" variant="ghost" onPress={() => { useRunTracker.getState().reset(); onDone(); router.back(); }} />
        </View>
        <Row className="mt-3 justify-center gap-1">
          <Ionicons name="information-circle-outline" size={14} color={C.faint} />
          <Text className="text-[12px] text-faint">Calories are a rough estimate.</Text>
        </Row>
      </ScrollView>
    </SafeAreaView>
  );
}
