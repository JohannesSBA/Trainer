import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Text, TextInput, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';

import { newPRsFor } from '@/domain/analytics';
import { formatDayLabel, localDate } from '@/domain/dates';
import { exerciseName } from '@/domain/exercises';
import { sessionVolumeKg, workingSets } from '@/domain/progression';
import { formatDuration, formatWeight } from '@/domain/units';
import { useStore } from '@/state/store';
import { Banner, Button, Card, IconButton, Row, Screen, Section, Stat } from '@/ui/primitives';
import { C } from '@/ui/theme';

export default function WorkoutSummary() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const w = useStore((s) => s.workouts.find((x) => x.id === id));
  const workouts = useStore((s) => s.workouts);
  const runs = useStore((s) => s.runs);
  const custom = useStore((s) => s.customExercises);
  const units = useStore((s) => s.profile?.units ?? 'metric');
  const [tplName, setTplName] = useState<string | undefined>();
  const [saved, setSaved] = useState(false);

  if (!w) {
    return (
      <Screen>
        <Row className="mt-2"><IconButton icon="chevron-back" label="Back" onPress={() => router.back()} /></Row>
        <Text className="mt-4 text-muted">Workout not found.</Text>
      </Screen>
    );
  }
  const prs = w.endedAt ? newPRsFor(w.id, workouts, runs) : [];
  const dur = w.endedAt ? (Date.parse(w.endedAt) - Date.parse(w.startedAt)) / 1000 : 0;
  const sets = w.exercises.reduce((a, e) => a + workingSets(e.sets).length, 0);

  const del = () => {
    const go = () => { useStore.getState().deleteWorkout(w.id); router.back(); };
    if (Platform.OS === 'web') return go();
    Alert.alert('Delete workout?', 'This removes it from your history.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: go }]);
  };

  return (
    <Screen>
      <Row className="mb-4 mt-2 justify-between">
        <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <IconButton icon="trash-outline" label="Delete workout" color={C.danger} onPress={del} />
      </Row>
      <Text className="text-[13px] font-semibold uppercase tracking-widest text-accent">{formatDayLabel(localDate(w.startedAt))}</Text>
      <Text className="mb-5 mt-1 text-[32px] font-bold tracking-tight text-ink">{w.title}</Text>
      <Card className="mb-5">
        <Row className="justify-between">
          <Stat small label="Time" value={formatDuration(dur)} />
          <Stat small label="Volume" value={formatWeight(sessionVolumeKg(w), units, false)} unit={units === 'metric' ? 'kg' : 'lb'} />
          <Stat small label="Sets" value={String(sets)} />
          {w.rpe ? <Stat small label="RPE" value={String(w.rpe)} /> : null}
        </Row>
      </Card>

      {prs.length ? (
        <Section title="New personal records">
          {prs.map((p, i) => (
            <Animated.View key={p.key} entering={ZoomIn.delay(i * 120)}>
              <Card className="mb-2 border-accent/50">
                <Row className="gap-3">
                  <Ionicons name="trophy" size={22} color={C.accent} />
                  <Text className="flex-1 text-[15px] font-semibold text-ink">{exerciseName(p.exerciseId ?? '', custom)}</Text>
                  <Text className="text-[15px] font-bold text-accent">{formatWeight(p.value, units)} e1RM</Text>
                </Row>
              </Card>
            </Animated.View>
          ))}
        </Section>
      ) : null}

      <Section title="Exercises">
        {w.exercises.map((e) => (
          <Card key={e.id} className="mb-2.5">
            <Text className="mb-2 text-[16px] font-semibold text-ink">{exerciseName(e.exerciseId, custom)}</Text>
            {e.sets.map((s, i) => (
              <Row key={s.id} className="justify-between py-0.5">
                <Text className="text-[14px] text-muted">Set {i + 1}</Text>
                <Text style={{ fontVariant: ['tabular-nums'] }} className="text-[14px] text-ink">{s.weightKg ? formatWeight(s.weightKg, units) : 'BW'} × {s.reps}{s.rpe ? ` @${s.rpe}` : ''}</Text>
              </Row>
            ))}
            {e.notes ? <Text className="mt-2 text-[13px] text-muted">{e.notes}</Text> : null}
          </Card>
        ))}
      </Section>
      {w.notes ? <Banner text={w.notes} /> : null}

      {saved ? <Banner tone="ok" text="Saved as a template — find it in the Track tab." /> : tplName !== undefined ? (
        <View className="mb-3">
          <TextInput value={tplName} onChangeText={setTplName} placeholder="Template name" placeholderTextColor={C.faint} className="mb-2 h-12 rounded-xl border border-line bg-elevated px-3 text-[16px] text-ink" autoFocus />
          <Button label="Save template" disabled={!tplName.trim()} onPress={() => { useStore.getState().saveTemplateFromWorkout(w.id, tplName.trim()); setSaved(true); }} />
        </View>
      ) : (
        <Button label="Save as template" icon="bookmark-outline" variant="secondary" onPress={() => setTplName(w.title)} />
      )}
      <View className="h-3" />
      <Button label="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
    </Screen>
  );
}
