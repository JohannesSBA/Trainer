import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';

import { addDays, formatDayLabel, today } from '@/domain/dates';
import { RUN_TITLE } from '@/domain/planner';
import type { RunSource, RunType } from '@/domain/types';
import { displayToKm, distLabel, estimateRunCalories, formatPace, parseClock } from '@/domain/units';
import { useStore } from '@/state/store';
import { Banner, Button, Chip, Field, IconButton, Row, Screen, Section, Segmented, Title, success, tap } from '@/ui/primitives';
import { C } from '@/ui/theme';

export default function ManualRun() {
  const { sessionId } = useLocalSearchParams<{ sessionId?: string }>();
  const session = useStore((s) => s.sessions.find((x) => x.id === sessionId));
  const profile = useStore((s) => s.profile);
  const units = profile?.units ?? 'metric';
  const [date, setDate] = useState(session && session.date <= today() ? session.date : today());
  const [runType, setRunType] = useState<RunType>(session?.run?.runType ?? 'easy');
  const [source, setSource] = useState<RunSource>('treadmill');
  const [dist, setDist] = useState('');
  const [time, setTime] = useState('');
  const [elev, setElev] = useState('');
  const [rpe, setRpe] = useState<number | undefined>();
  const [notes, setNotes] = useState('');

  const km = displayToKm(Number(dist.replace(',', '.')) || 0, units);
  const sec = parseClock(time) ?? 0;
  const valid = km > 0 && sec > 60;
  const days = Array.from({ length: 8 }, (_, i) => addDays(today(), -i));

  const save = () => {
    const start = new Date(`${date}T12:00:00`);
    const id = useStore.getState().saveRun({
      scheduledSessionId: session?.id,
      runType,
      startedAt: start.toISOString(),
      durationSec: sec,
      distanceKm: km,
      elevationGainM: elev ? Number(elev) * (units === 'imperial' ? 0.3048 : 1) : undefined,
      source,
      rpe,
      notes: notes.trim() || undefined,
      caloriesEst: estimateRunCalories(km, profile?.weightKg),
    });
    success();
    router.replace(`/run/${id}`);
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <Screen edges={['top', 'bottom']}>
        <Row className="mt-2 justify-end"><IconButton icon="close" label="Close" onPress={() => router.back()} /></Row>
        <Title sub={session ? `For: ${session.title}` : undefined}>Log a run</Title>
        <Section title="Where">
          <Segmented options={[{ value: 'treadmill', label: 'Treadmill' }, { value: 'manual', label: 'Other device / outdoor' }]} value={source} onChange={setSource} />
        </Section>
        <Section title="When">
          <View className="flex-row flex-wrap">{days.map((d) => <Chip key={d} label={formatDayLabel(d)} selected={d === date} onPress={() => setDate(d)} />)}</View>
        </Section>
        <Section title="Type">
          <View className="flex-row flex-wrap">{(Object.keys(RUN_TITLE) as RunType[]).map((r) => <Chip key={r} label={RUN_TITLE[r]} color={C.run} selected={runType === r} onPress={() => setRunType(r)} />)}</View>
        </Section>
        <Row className="gap-3">
          <View className="flex-1"><Field label={`Distance (${distLabel(units)})`} keyboardType="decimal-pad" value={dist} onChangeText={setDist} placeholder="5.0" /></View>
          <View className="flex-1"><Field label="Time (h:mm:ss)" value={time} onChangeText={setTime} placeholder="28:30" keyboardType="numbers-and-punctuation" /></View>
        </Row>
        {valid ? <Banner tone="ok" text={`Average pace ${formatPace(sec / km, units)}`} /> : null}
        <Field label={`Elevation gain (${units === 'metric' ? 'm' : 'ft'}, optional)`} keyboardType="number-pad" value={elev} onChangeText={setElev} />
        <Text className="mb-2 text-[14px] font-medium text-muted">Perceived exertion (RPE)</Text>
        <View className="mb-4 flex-row flex-wrap gap-2">
          {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <Pressable key={n} onPress={() => { tap(); setRpe(n); }} accessibilityRole="button" accessibilityState={{ selected: rpe === n }} className={`h-11 w-11 items-center justify-center rounded-xl ${rpe === n ? 'bg-run' : 'bg-elevated'}`}>
              <Text className={`font-bold ${rpe === n ? 'text-bg' : 'text-ink'}`}>{n}</Text>
            </Pressable>
          ))}
        </View>
        <Field label="Notes" value={notes} onChangeText={setNotes} multiline placeholder="Optional" />
        <Button label="Save run" size="lg" variant="run" disabled={!valid} onPress={save} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
