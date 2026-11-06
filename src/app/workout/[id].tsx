import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { exerciseName, getExercise } from '@/domain/exercises';
import { lastPerformance, recommendLoad, sessionVolumeKg, workingSets } from '@/domain/progression';
import type { LoggedExercise, LoggedSet, Units } from '@/domain/types';
import { displayToKg, formatDuration, formatWeight, kgToDisplay, weightLabel } from '@/domain/units';
import { RestBar, useRestTimer } from '@/features/rest-timer';
import { useStore } from '@/state/store';
import { Button, IconButton, Row, success, tap } from '@/ui/primitives';
import { C } from '@/ui/theme';

const RPE_CYCLE = [undefined, 6, 7, 7.5, 8, 8.5, 9, 9.5, 10] as const;

function useElapsed(startIso: string, endIso?: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (endIso) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [endIso]);
  return Math.max(0, ((endIso ? Date.parse(endIso) : now) - Date.parse(startIso)) / 1000);
}

export default function ActiveWorkout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const w = useStore((s) => s.workouts.find((x) => x.id === id));
  const history = useStore((s) => s.workouts);
  const custom = useStore((s) => s.customExercises);
  const units = useStore((s) => s.profile?.units ?? 'metric');
  const st = useStore.getState();
  const timer = useRestTimer();
  const insets = useSafeAreaInsets();
  const [finishing, setFinishing] = useState(false);
  const elapsed = useElapsed(w?.startedAt ?? '1970-01-01T00:00:00Z', w?.endedAt);

  const prior = useMemo(() => history.filter((x) => x.id !== id), [history, id]);

  if (!w) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} className="items-center justify-center">
        <Text className="text-muted">Workout not found.</Text>
        <Button label="Close" variant="secondary" onPress={() => router.back()} className="mt-4" />
      </SafeAreaView>
    );
  }

  const totalSets = w.exercises.reduce((a, e) => a + e.sets.length, 0);
  const doneSets = w.exercises.reduce((a, e) => a + e.sets.filter((s) => s.completed).length, 0);
  const currentIdx = w.exercises.findIndex((e) => e.sets.some((s) => !s.completed));
  const remaining = w.exercises.filter((e) => e.sets.some((s) => !s.completed)).length;

  const discard = () => {
    const go = () => { st.discardWorkout(w.id); router.back(); };
    if (Platform.OS === 'web') return go();
    Alert.alert('Discard workout?', 'Logged sets will be lost.', [{ text: 'Keep logging', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: go }]);
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
        <View className="border-b border-line px-4 pb-3 pt-1">
          <Row className="justify-between">
            <IconButton icon="chevron-down" label="Minimize workout" onPress={() => router.back()} />
            <View className="items-center">
              <Text className="text-[15px] font-semibold text-ink" numberOfLines={1}>{w.title}</Text>
              <Text style={{ fontVariant: ['tabular-nums'] }} className="text-[13px] text-muted">{formatDuration(elapsed)} · {doneSets}/{totalSets} sets · {remaining} left</Text>
            </View>
            <Pressable accessibilityRole="button" onPress={() => { tap(); setFinishing(true); }} className="h-10 items-center justify-center rounded-xl bg-accent px-4">
              <Text className="font-semibold text-bg">Finish</Text>
            </Pressable>
          </Row>
          <View className="mt-3 h-1 overflow-hidden rounded-full bg-elevated">
            <View style={{ width: `${totalSets ? (doneSets / totalSets) * 100 : 0}%` }} className="h-full bg-accent" />
          </View>
        </View>

        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 160 }} keyboardShouldPersistTaps="handled">
          {w.exercises.map((e, i) => (
            <Animated.View key={e.id} layout={LinearTransition}>
              <ExerciseBlock
                workoutId={w.id}
                e={e}
                units={units}
                isCurrent={i === currentIdx}
                last={lastPerformance(e.exerciseId, prior)?.sets}
                name={exerciseName(e.exerciseId, custom)}
                onCompleteSet={() => timer.start(e.restSec)}
              />
            </Animated.View>
          ))}
          {!w.exercises.length ? <Text className="my-8 text-center text-[15px] text-muted">Add your first exercise to get started.</Text> : null}
          <Button label="Add exercise" icon="add" variant="secondary" onPress={() => router.push({ pathname: '/exercises', params: { workoutId: w.id, mode: 'add' } })} />
          <Field label="Workout notes" value={w.notes ?? ''} onChange={(notes) => st.updateWorkout(w.id, (x) => ({ ...x, notes }))} />
          <Pressable onPress={discard} className="mt-6 items-center py-3" accessibilityRole="button">
            <Text className="text-[15px] font-medium text-danger">Discard workout</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
      <RestBar timer={timer} bottom={insets.bottom + 12} />
      <FinishModal visible={finishing} onClose={() => setFinishing(false)} workoutId={w.id} units={units} />
    </SafeAreaView>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <View className="mt-5">
      <Text className="mb-2 text-[13px] text-muted">{label}</Text>
      <TextInput value={v} onChangeText={setV} onEndEditing={() => onChange(v)} onBlur={() => onChange(v)} multiline placeholder="How did it feel?" placeholderTextColor={C.faint} className="min-h-[56px] rounded-2xl border border-line bg-elevated px-4 py-3 text-[15px] text-ink" />
    </View>
  );
}

function ExerciseBlock({ workoutId, e, units, isCurrent, last, name, onCompleteSet }: { workoutId: string; e: LoggedExercise; units: Units; isCurrent: boolean; last?: LoggedSet[]; name: string; onCompleteSet: () => void }) {
  const st = useStore.getState();
  const [notesOpen, setNotesOpen] = useState(!!e.notes);
  const rec = e.plannedRepsMin ? recommendLoad({ exerciseId: e.exerciseId, repsMin: e.plannedRepsMin, repsMax: e.plannedRepsMax ?? e.plannedRepsMin }, last, units) : undefined;
  const lastStr = last?.length ? last.map((s) => `${formatWeight(s.weightKg, units, false)}×${s.reps}`).join('  ') : undefined;
  const allDone = e.sets.length > 0 && e.sets.every((s) => s.completed);
  const ex = getExercise(e.exerciseId);

  const swap = () => router.push({ pathname: '/exercises', params: { workoutId, mode: 'swap', leid: e.id, muscle: ex?.primary } });
  const menu = () => {
    const opts = [
      { text: 'Swap exercise', onPress: swap },
      { text: notesOpen ? 'Hide notes' : 'Add note', onPress: () => setNotesOpen(!notesOpen) },
      { text: 'Remove exercise', style: 'destructive' as const, onPress: () => st.removeExercise(workoutId, e.id) },
      { text: 'Cancel', style: 'cancel' as const },
    ];
    if (Platform.OS === 'web') return swap();
    Alert.alert(name, undefined, opts);
  };

  return (
    <View className={`mb-4 rounded-3xl border bg-card p-4 ${isCurrent ? 'border-accent/60' : 'border-line'}`}>
      <Row className="justify-between">
        <View className="flex-1 pr-2">
          {isCurrent ? <Text className="mb-0.5 text-[11px] font-bold uppercase tracking-widest text-accent">Current</Text> : null}
          <Text className={`text-[18px] font-bold ${allDone ? 'text-muted' : 'text-ink'}`}>{name}</Text>
          {e.plannedSets ? <Text className="mt-0.5 text-[13px] text-muted">Plan: {e.plannedSets} × {e.plannedRepsMin}–{e.plannedRepsMax} · rest {Math.round(e.restSec / 60 * 10) / 10} min</Text> : null}
        </View>
        <IconButton icon="ellipsis-horizontal" label={`Options for ${name}`} onPress={menu} />
      </Row>
      {lastStr ? <Text className="mt-2 text-[13px] text-faint">Last time: {lastStr}</Text> : null}
      {e.planNote ? <Text className="mt-1 text-[13px] text-recover">{e.planNote}</Text> : rec && rec.change !== 'new' && isCurrent ? <Text className="mt-1 text-[13px] text-recover">{rec.reason}</Text> : null}
      {notesOpen ? <Field label="Exercise notes" value={e.notes ?? ''} onChange={(notes) => st.updateWorkout(workoutId, (w) => ({ ...w, exercises: w.exercises.map((x) => (x.id === e.id ? { ...x, notes } : x)) }))} /> : null}

      <Row className="mb-1 mt-3 px-1">
        <Text className="w-8 text-[11px] font-semibold uppercase text-faint">Set</Text>
        <Text className="flex-1 text-[11px] font-semibold uppercase text-faint">{weightLabel(units)}</Text>
        <Text className="flex-1 text-[11px] font-semibold uppercase text-faint">Reps</Text>
        <Text className="w-14 text-center text-[11px] font-semibold uppercase text-faint">RPE</Text>
        <View className="w-12" />
      </Row>
      {e.sets.map((s, i) => (
        <SetRow key={s.id} index={i} s={s} units={units} prev={last?.[i]} onChange={(patch) => st.updateSet(workoutId, e.id, s.id, patch)} onRemove={() => st.removeSet(workoutId, e.id, s.id)} onComplete={(done) => { st.updateSet(workoutId, e.id, s.id, { completed: done }); if (done) { success(); onCompleteSet(); } }} />
      ))}
      <Row className="mt-2 gap-2">
        <Button label="Add set" icon="add" size="sm" variant="secondary" className="flex-1" onPress={() => st.addSet(workoutId, e.id)} />
        {last?.length ? (
          <Button
            label="Copy last time"
            icon="copy-outline"
            size="sm"
            variant="ghost"
            onPress={() => st.updateWorkout(workoutId, (w) => ({ ...w, exercises: w.exercises.map((x) => (x.id === e.id ? { ...x, sets: x.sets.map((ss, j) => (ss.completed || !last[j] ? ss : { ...ss, weightKg: last[j].weightKg, reps: last[j].reps })) } : x)) }))}
          />
        ) : null}
      </Row>
    </View>
  );
}

function SetRow({ index, s, units, prev, onChange, onComplete, onRemove }: { index: number; s: LoggedSet; units: Units; prev?: LoggedSet; onChange: (p: Partial<LoggedSet>) => void; onComplete: (done: boolean) => void; onRemove: () => void }) {
  const toText = (kg: number) => {
    const v = kgToDisplay(kg, units);
    return v ? String(Math.round(v * 4) / 4) : '';
  };
  // Inputs show the stored value unless the user is mid-edit (draft).
  const [wtDraft, setWtDraft] = useState<string | undefined>();
  const [repsDraft, setRepsDraft] = useState<string | undefined>();
  const wt = wtDraft ?? toText(s.weightKg);
  const reps = repsDraft ?? (s.reps ? String(s.reps) : '');
  const commitW = () => {
    if (wtDraft === undefined) return;
    const n = Number(wtDraft.replace(',', '.'));
    if (wtDraft.trim() !== '' && isFinite(n) && n >= 0) onChange({ weightKg: displayToKg(n, units) });
    setWtDraft(undefined);
  };
  const commitR = () => {
    if (repsDraft === undefined) return;
    const n = parseInt(repsDraft, 10);
    if (isFinite(n) && n >= 0) onChange({ reps: n });
    setRepsDraft(undefined);
  };
  const cycleRpe = () => {
    const i = RPE_CYCLE.indexOf(s.rpe as (typeof RPE_CYCLE)[number]);
    onChange({ rpe: RPE_CYCLE[(i + 1) % RPE_CYCLE.length] });
  };
  const inputCls = `h-12 flex-1 mr-2 rounded-xl px-3 text-[18px] font-semibold ${s.completed ? 'bg-ok/10 text-ink' : 'bg-elevated text-ink'}`;
  return (
    <Animated.View entering={FadeIn} style={{ marginBottom: 8, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, width: '100%' }}>
      <Pressable onLongPress={onRemove} accessibilityLabel={`Set ${index + 1}. Long press to remove`} className="w-8">
        <Text className={`text-[15px] font-bold ${s.completed ? 'text-ok' : 'text-muted'}`}>{index + 1}</Text>
      </Pressable>
      <TextInput value={wt} onChangeText={setWtDraft} onEndEditing={commitW} onBlur={commitW} keyboardType="decimal-pad" selectTextOnFocus placeholder={prev ? toText(prev.weightKg) : '0'} placeholderTextColor={C.faint} className={inputCls} style={{ fontVariant: ['tabular-nums'], minWidth: 0, width: 0 }} accessibilityLabel={`Set ${index + 1} weight`} />
      <TextInput value={reps} onChangeText={setRepsDraft} onEndEditing={commitR} onBlur={commitR} keyboardType="number-pad" selectTextOnFocus placeholder={prev ? String(prev.reps) : '0'} placeholderTextColor={C.faint} className={inputCls} style={{ fontVariant: ['tabular-nums'], minWidth: 0, width: 0 }} accessibilityLabel={`Set ${index + 1} reps`} />
      <Pressable onPress={() => { tap(); cycleRpe(); }} accessibilityRole="button" accessibilityLabel={`RPE ${s.rpe ?? 'not set'}. Tap to change`} className="mr-2 h-12 w-12 items-center justify-center rounded-xl bg-elevated">
        <Text className={`text-[15px] font-semibold ${s.rpe ? 'text-ink' : 'text-faint'}`}>{s.rpe ?? '–'}</Text>
      </Pressable>
      <Pressable
        onPress={() => { commitW(); commitR(); onComplete(!s.completed); }}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: s.completed }}
        accessibilityLabel={`Complete set ${index + 1}`}
        className={`h-12 w-12 items-center justify-center rounded-xl ${s.completed ? 'bg-ok' : 'border border-line bg-elevated'}`}
      >
        <Ionicons name="checkmark" size={24} color={s.completed ? C.bg : C.faint} />
      </Pressable>
    </Animated.View>
  );
}

function FinishModal({ visible, onClose, workoutId, units }: { visible: boolean; onClose: () => void; workoutId: string; units: Units }) {
  const w = useStore((s) => s.workouts.find((x) => x.id === workoutId));
  const [rpe, setRpe] = useState<number | undefined>();
  if (!w) return null;
  const done = w.exercises.reduce((a, e) => a + workingSets(e.sets).length, 0);
  const vol = sessionVolumeKg({ ...w, exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.filter((s) => s.completed) })) });
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable className="flex-1 bg-black/60" onPress={onClose} />
      <View className="rounded-t-3xl border-t border-line bg-surface p-5 pb-10">
        <Text className="text-[22px] font-bold text-ink">Finish workout</Text>
        <Text className="mt-1 text-[14px] text-muted">{done} sets · {formatWeight(vol, units)} volume. Unchecked sets are discarded.</Text>
        <Text className="mb-2 mt-5 text-[14px] font-medium text-ink">How hard was it overall? (session RPE)</Text>
        <View className="flex-row flex-wrap gap-2">
          {[5, 6, 7, 8, 9, 10].map((n) => (
            <Pressable key={n} onPress={() => { tap(); setRpe(n); }} accessibilityRole="button" accessibilityState={{ selected: rpe === n }} className={`h-12 w-12 items-center justify-center rounded-xl ${rpe === n ? 'bg-accent' : 'bg-elevated'}`}>
              <Text className={`text-[16px] font-bold ${rpe === n ? 'text-bg' : 'text-ink'}`}>{n}</Text>
            </Pressable>
          ))}
        </View>
        <View className="mt-6 gap-2.5">
          <Button
            label={done ? 'Save workout' : 'Nothing logged yet'}
            size="lg"
            disabled={!done}
            onPress={() => {
              useStore.getState().finishWorkout(workoutId, { rpe });
              success();
              onClose();
              router.replace(`/history/${workoutId}`);
            }}
          />
          <Button label="Keep going" variant="secondary" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
