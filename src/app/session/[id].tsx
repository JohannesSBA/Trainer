import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert, Platform, Text, View } from 'react-native';

import { addDays, formatDayLabel, startOfWeek, today, weekDates } from '@/domain/dates';
import { exerciseName } from '@/domain/exercises';
import type { PlannedExercise, ScheduledSession } from '@/domain/types';
import { displayToKm, formatDistance, formatWeight, kmToDisplay, paceRange } from '@/domain/units';
import { startSession } from '@/features/actions';
import { useStore } from '@/state/store';
import { STATUS_META, kindIcon } from '@/ui/fitness';
import { Banner, Button, Card, Chip, IconButton, Row, Screen, Section, Stepper } from '@/ui/primitives';
import { C, kindColor } from '@/ui/theme';

const confirm = (title: string, msg: string, onOk: () => void) => {
  if (Platform.OS === 'web') return onOk();
  Alert.alert(title, msg, [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', style: 'destructive', onPress: onOk }]);
};

export default function SessionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useStore((st) => st.sessions.find((x) => x.id === id));
  const units = useStore((st) => st.profile?.units ?? 'metric');
  const { moveSession, setSessionStatus, updateSession, deleteSession } = useStore.getState();

  if (!s) {
    return (
      <Screen>
        <Row className="mb-4 mt-2"><IconButton icon="chevron-back" label="Back" onPress={() => router.back()} /></Row>
        <Text className="text-[16px] text-muted">This session no longer exists.</Text>
      </Screen>
    );
  }
  const color = kindColor(s.kind);
  const t = today();
  const days = weekDates(startOfWeek(s.date < t ? t : s.date)).filter((d) => d >= t);
  const editable = s.status !== 'completed';

  const setEx = (i: number, patch: Partial<PlannedExercise>) =>
    s.strength && updateSession(s.id, { strength: { ...s.strength, exercises: s.strength.exercises.map((e, j) => (j === i ? { ...e, ...patch } : e)) }, source: s.source === 'deterministic' ? 'manual' : s.source });

  return (
    <Screen>
      <Row className="mb-4 mt-2 justify-between">
        <IconButton icon="chevron-back" label="Back" onPress={() => router.back()} />
        <IconButton icon="trash-outline" label="Delete session" color={C.danger} onPress={() => confirm('Delete session?', 'It will be removed from your plan.', () => { deleteSession(s.id); router.back(); })} />
      </Row>
      <Row className="gap-2">
        <Ionicons name={kindIcon(s)} size={18} color={color} />
        <Text style={{ color }} className="text-[13px] font-semibold uppercase tracking-wider">{formatDayLabel(s.date)} · {STATUS_META[s.status].label}</Text>
      </Row>
      <Text className="mb-5 mt-2 text-[32px] font-bold tracking-tight text-ink">{s.title}</Text>

      {s.kind === 'run' && s.run ? (
        <Section title="Prescription">
          <Card>
            <Row className="mb-3 justify-between">
              <View>
                <Text className="text-[12px] uppercase tracking-wider text-muted">Target</Text>
                <Text className="mt-1 text-[22px] font-bold text-ink">{s.run.distanceKm ? formatDistance(s.run.distanceKm, units, 1) : `${s.run.durationMin} min`}</Text>
              </View>
              <View className="items-end">
                <Text className="text-[12px] uppercase tracking-wider text-muted">Pace range</Text>
                <Text className="mt-1 text-[22px] font-bold text-run">{paceRange(s.run.paceMinSecPerKm, s.run.paceMaxSecPerKm, units) ?? 'By feel'}</Text>
              </View>
            </Row>
            {s.run.warmup ? <Line icon="sunny-outline" label="Warm-up" text={s.run.warmup} /> : null}
            {s.run.structure.map((x, i) => <Line key={i} icon="flash-outline" label={i === 0 ? 'Main set' : ''} text={x} />)}
            {s.run.cooldown ? <Line icon="snow-outline" label="Cool-down" text={s.run.cooldown} /> : null}
            {s.run.purpose ? <Text className="mt-3 text-[14px] leading-5 text-muted">{s.run.purpose}</Text> : null}
          </Card>
          {editable && s.run.distanceKm ? (
            <View className="mt-3">
              <Text className="mb-2 text-[13px] text-muted">Adjust distance</Text>
              <Stepper label="distance" value={Math.round(kmToDisplay(s.run.distanceKm, units) * 10) / 10} step={0.5} min={1} max={42} format={(v) => `${v} ${units === 'metric' ? 'km' : 'mi'}`} onChange={(v) => updateSession(s.id, { run: { ...s.run!, distanceKm: displayToKm(v, units) } })} />
            </View>
          ) : null}
        </Section>
      ) : null}

      {s.kind === 'strength' && s.strength ? (
        <Section title={`${s.strength.exercises.length} exercises`}>
          {s.strength.exercises.map((e, i) => (
            <Card key={`${e.exerciseId}-${i}`} className="mb-2.5">
              <Row className="justify-between">
                <Text className="flex-1 text-[16px] font-semibold text-ink">{exerciseName(e.exerciseId)}</Text>
                <Text style={{ fontVariant: ['tabular-nums'] }} className="text-[14px] text-muted">{e.sets} × {e.repsMin}–{e.repsMax}{e.targetWeightKg ? ` @ ${formatWeight(e.targetWeightKg, units)}` : ''}</Text>
              </Row>
              {e.note ? <Text className="mt-1.5 text-[13px] text-muted">{e.note}</Text> : null}
              {editable ? (
                <Row className="mt-3 gap-2">
                  <View className="flex-1"><Stepper label="sets" value={e.sets} min={1} max={8} onChange={(v) => setEx(i, { sets: v })} format={(v) => `${v} sets`} /></View>
                  <IconButton icon="close" label="Remove exercise" onPress={() => s.strength!.exercises.length > 1 && updateSession(s.id, { strength: { ...s.strength!, exercises: s.strength!.exercises.filter((_, j) => j !== i) } })} />
                </Row>
              ) : null}
            </Card>
          ))}
        </Section>
      ) : null}

      {s.kind === 'rest' ? <Banner tone="info" icon="moon" text="Rest is where adaptation happens. Easy walking, mobility and good sleep all count." /> : null}
      {s.notes ? <Banner text={s.notes} /> : null}

      {editable && s.kind !== 'rest' ? (
        <Section title="Move to">
          <View className="flex-row flex-wrap">
            {days.map((d) => <Chip key={d} label={formatDayLabel(d)} selected={d === s.date} onPress={() => moveSession(s.id, d)} />)}
            <Chip label="Next week" onPress={() => moveSession(s.id, addDays(s.date, 7))} />
          </View>
        </Section>
      ) : null}

      <View className="gap-2.5">
        {editable && (s.kind === 'strength' || s.kind === 'run') ? (
          <Button label={s.kind === 'run' ? 'Start GPS run' : 'Start workout'} icon="play" size="lg" variant={s.kind === 'run' ? 'run' : 'primary'} onPress={() => startSession(s)} />
        ) : null}
        {editable && s.kind === 'run' ? <Button label="Log run manually" icon="create-outline" variant="secondary" onPress={() => router.push({ pathname: '/run/manual', params: { sessionId: s.id } })} /> : null}
        {s.completedRef ? <Button label="View result" icon="analytics-outline" variant="secondary" onPress={() => router.push(s.completedRef!.type === 'run' ? `/run/${s.completedRef!.id}` : `/history/${s.completedRef!.id}`)} /> : null}
        <StatusButtons s={s} onSet={(st) => setSessionStatus(s.id, st)} />
      </View>
    </Screen>
  );
}

function StatusButtons({ s, onSet }: { s: ScheduledSession; onSet: (st: ScheduledSession['status']) => void }) {
  if (s.kind === 'rest') return null;
  const opts: ScheduledSession['status'][] = ['completed', 'partial', 'skipped', 'planned'];
  return (
    <View className="mt-2">
      <Text className="mb-2 text-[13px] text-muted">Mark as</Text>
      <View className="flex-row flex-wrap">
        {opts.map((o) => <Chip key={o} label={STATUS_META[o].label} color={STATUS_META[o].color === C.muted ? C.ink : STATUS_META[o].color} selected={s.status === o} onPress={() => onSet(o)} />)}
      </View>
    </View>
  );
}

function Line({ icon, label, text }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; text: string }) {
  return (
    <Row className="items-start gap-2.5 py-1.5">
      <Ionicons name={icon} size={16} color={C.muted} style={{ marginTop: 2 }} />
      <Text className="flex-1 text-[15px] leading-5 text-ink">{label ? <Text className="font-semibold">{label}: </Text> : null}{text}</Text>
    </Row>
  );
}
