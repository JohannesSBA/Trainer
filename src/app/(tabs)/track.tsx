import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, Text, View } from 'react-native';

import { formatDayLabel, today, localDate } from '@/domain/dates';
import { exerciseName } from '@/domain/exercises';
import { RUN_TITLE } from '@/domain/planner';
import { sessionVolumeKg, workingSets } from '@/domain/progression';
import { formatDistance, formatDuration, formatPace, formatWeight } from '@/domain/units';
import { startBlankWorkout, startSession } from '@/features/actions';
import { useStore } from '@/state/store';
import { SessionRow } from '@/ui/fitness';
import { Button, Card, Empty, Row, Screen, Section, Segmented, Title } from '@/ui/primitives';
import { C } from '@/ui/theme';

export default function Track() {
  const [tab, setTab] = useState<'strength' | 'run'>('strength');
  return (
    <Screen>
      <Title>Track</Title>
      <Segmented options={[{ value: 'strength', label: 'Strength' }, { value: 'run', label: 'Running' }]} value={tab} onChange={setTab} />
      <View className="h-5" />
      {tab === 'strength' ? <StrengthTab /> : <RunTab />}
    </Screen>
  );
}

function StrengthTab() {
  const router = useRouter();
  const units = useStore((s) => s.profile?.units ?? 'metric');
  const sessions = useStore((s) => s.sessions);
  const templates = useStore((s) => s.templates);
  const allWorkouts = useStore((s) => s.workouts);
  const workouts = allWorkouts.filter((w) => w.endedAt).slice(0, 20);
  const deleteTemplate = useStore((s) => s.deleteTemplate);
  const todays = sessions.filter((s) => s.date === today() && s.kind === 'strength' && s.status === 'planned');

  return (
    <>
      {todays.map((s) => (
        <View key={s.id} className="mb-3">
          <SessionRow s={s} units={units} onPress={() => router.push(`/session/${s.id}`)} />
          <Button label={`Start ${s.title}`} icon="play" onPress={() => startSession(s)} />
        </View>
      ))}
      <Row className="mb-6 gap-3">
        <Button label="Empty workout" icon="add" variant={todays.length ? 'secondary' : 'primary'} className="flex-1" onPress={() => startBlankWorkout()} />
        <Button label="Exercises" icon="list" variant="secondary" onPress={() => router.push({ pathname: '/exercises', params: { mode: 'browse' } })} />
      </Row>

      <Section title="Templates">
        {templates.length === 0 ? (
          <Text className="text-[14px] text-muted">Finish a workout and tap “Save as template” to reuse it.</Text>
        ) : (
          templates.map((t) => (
            <Card key={t.id} className="mb-2.5">
              <Row className="justify-between">
                <View className="flex-1 pr-2">
                  <Text className="text-[16px] font-semibold text-ink">{t.name}</Text>
                  <Text className="mt-0.5 text-[13px] text-muted" numberOfLines={1}>{t.exercises.map((e) => exerciseName(e.exerciseId)).join(' · ')}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Delete template ${t.name}`}
                  hitSlop={8}
                  onPress={() => (Platform.OS === 'web' ? deleteTemplate(t.id) : Alert.alert('Delete template?', t.name, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => deleteTemplate(t.id) }]))}
                  className="mr-3"
                >
                  <Ionicons name="trash-outline" size={18} color={C.faint} />
                </Pressable>
                <Button label="Start" size="sm" onPress={() => startBlankWorkout(t.id)} />
              </Row>
            </Card>
          ))
        )}
      </Section>

      <Section title="History">
        {workouts.length === 0 ? (
          <Empty icon="barbell-outline" title="No workouts yet" body="Logged workouts show up here with volume and sets." />
        ) : (
          workouts.map((w) => (
            <Card key={w.id} className="mb-2.5" onPress={() => router.push(`/history/${w.id}`)} accessibilityLabel={`${w.title}, ${formatDayLabel(localDate(w.startedAt))}`}>
              <Row className="justify-between">
                <Text className="text-[16px] font-semibold text-ink">{w.title}</Text>
                <Text className="text-[13px] text-muted">{formatDayLabel(localDate(w.startedAt))}</Text>
              </Row>
              <Text className="mt-1 text-[13px] text-muted">
                {formatDuration((Date.parse(w.endedAt!) - Date.parse(w.startedAt)) / 1000)} · {w.exercises.reduce((a, e) => a + workingSets(e.sets).length, 0)} sets · {formatWeight(sessionVolumeKg(w), units)}
              </Text>
            </Card>
          ))
        )}
      </Section>
    </>
  );
}

function RunTab() {
  const router = useRouter();
  const units = useStore((s) => s.profile?.units ?? 'metric');
  const sessions = useStore((s) => s.sessions);
  const allRuns = useStore((s) => s.runs);
  const runs = allRuns.slice(0, 25);
  const todays = sessions.filter((s) => s.date === today() && s.kind === 'run' && s.status === 'planned');
  return (
    <>
      {todays.map((s) => (
        <View key={s.id} className="mb-3">
          <SessionRow s={s} units={units} onPress={() => router.push(`/session/${s.id}`)} />
        </View>
      ))}
      <Button label={todays.length ? `Start ${todays[0].title}` : 'Start a run'} icon="navigate" size="lg" variant="run" onPress={() => (todays[0] ? startSession(todays[0]) : router.push('/run/live'))} />
      <Button label="Log treadmill / other device" icon="create-outline" variant="secondary" className="mb-6 mt-3" onPress={() => router.push({ pathname: '/run/manual', params: todays[0] ? { sessionId: todays[0].id } : {} })} />
      <Section title="Recent runs">
        {runs.length === 0 ? (
          <Empty icon="walk-outline" title="No runs yet" body="GPS and manually logged runs appear here." />
        ) : (
          runs.map((r) => (
            <Card key={r.id} className="mb-2.5" onPress={() => router.push(`/run/${r.id}`)} accessibilityLabel={`${RUN_TITLE[r.runType]} ${formatDistance(r.distanceKm, units)}`}>
              <Row className="justify-between">
                <Row className="gap-2">
                  <Ionicons name={r.source === 'gps' ? 'navigate' : 'create-outline'} size={14} color={C.run} />
                  <Text className="text-[16px] font-semibold text-ink">{RUN_TITLE[r.runType]}</Text>
                </Row>
                <Text className="text-[13px] text-muted">{formatDayLabel(localDate(r.startedAt))}</Text>
              </Row>
              <Text className="mt-1 text-[13px] text-muted">{formatDistance(r.distanceKm, units)} · {formatDuration(r.durationSec)} · {formatPace(r.durationSec / r.distanceKm, units)}</Text>
            </Card>
          ))
        )}
      </Section>
    </>
  );
}
