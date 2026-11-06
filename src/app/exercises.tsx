import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EXERCISES, isAvailable, MUSCLE_LABEL } from '@/domain/exercises';
import type { Exercise, MuscleGroup } from '@/domain/types';
import { useStore } from '@/state/store';
import { Button, Chip, IconButton, Row, tap } from '@/ui/primitives';
import { C } from '@/ui/theme';

export default function ExercisePicker() {
  const { workoutId, mode, leid, muscle } = useLocalSearchParams<{ workoutId?: string; mode?: 'add' | 'swap' | 'browse'; leid?: string; muscle?: MuscleGroup }>();
  const custom = useStore((s) => s.customExercises);
  const equipment = useStore((s) => s.profile?.equipment ?? []);
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<MuscleGroup | undefined>(muscle);
  const [onlyMine, setOnlyMine] = useState(true);
  const [creating, setCreating] = useState(false);

  const all = useMemo(() => [...custom, ...EXERCISES], [custom]);
  const list = all.filter(
    (e) => (!group || e.primary === group || e.secondary.includes(group)) && (!q || e.name.toLowerCase().includes(q.toLowerCase())) && (!onlyMine || e.custom || isAvailable(e, equipment)),
  );

  const pick = (e: Exercise) => {
    tap();
    const st = useStore.getState();
    if (workoutId && mode === 'swap' && leid) st.swapExercise(workoutId, leid, e.id);
    else if (workoutId) st.addExerciseToWorkout(workoutId, e.id);
    router.back();
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: C.bg }}>
      <View className="px-5 pt-2">
        <Row className="justify-between">
          <Text className="text-[26px] font-bold text-ink">{mode === 'swap' ? 'Swap exercise' : workoutId ? 'Add exercise' : 'Exercises'}</Text>
          <IconButton icon="close" label="Close" onPress={() => router.back()} />
        </Row>
        <View className="mt-3 flex-row items-center rounded-2xl border border-line bg-elevated px-3">
          <Ionicons name="search" size={18} color={C.muted} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search" placeholderTextColor={C.faint} className="h-12 flex-1 px-2 text-[16px] text-ink" autoCorrect={false} />
        </View>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          className="mt-3 max-h-14"
          data={[undefined, ...(Object.keys(MUSCLE_LABEL) as MuscleGroup[])]}
          keyExtractor={(x) => x ?? 'all'}
          renderItem={({ item }) => <Chip label={item ? MUSCLE_LABEL[item] : 'All'} selected={group === item} onPress={() => setGroup(item)} />}
        />
        <Pressable onPress={() => setOnlyMine(!onlyMine)} className="mb-2 flex-row items-center gap-2 py-1" accessibilityRole="checkbox" accessibilityState={{ checked: onlyMine }}>
          <Ionicons name={onlyMine ? 'checkbox' : 'square-outline'} size={20} color={onlyMine ? C.accent : C.faint} />
          <Text className="text-[14px] text-muted">Only equipment I have</Text>
        </Pressable>
      </View>
      <FlatList
        data={list}
        keyExtractor={(e) => e.id}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={creating ? <CreateExercise initialName={q} onDone={(e) => { setCreating(false); if (e && workoutId) pick(e); }} /> : <Button label="Create custom exercise" icon="add" variant="ghost" onPress={() => setCreating(true)} className="mb-2" />}
        renderItem={({ item: e }) => (
          <Pressable onPress={() => (workoutId ? pick(e) : undefined)} className="flex-row items-center border-b border-line py-3.5 active:opacity-70" accessibilityRole="button" accessibilityLabel={e.name}>
            <View className="flex-1">
              <Text className="text-[16px] font-medium text-ink">{e.name}{e.custom ? '  ·  custom' : ''}</Text>
              <Text className="mt-0.5 text-[13px] text-muted">{MUSCLE_LABEL[e.primary]}{e.secondary.length ? ` · ${e.secondary.map((m) => MUSCLE_LABEL[m]).join(', ')}` : ''} · {e.equipment.join(', ').replace(/_/g, ' ')}</Text>
            </View>
            {workoutId ? <Ionicons name={mode === 'swap' ? 'swap-horizontal' : 'add-circle-outline'} size={24} color={C.accent} /> : null}
          </Pressable>
        )}
        ListEmptyComponent={<Text className="mt-8 text-center text-muted">No exercises match.</Text>}
      />
    </SafeAreaView>
  );
}

function CreateExercise({ initialName, onDone }: { initialName: string; onDone: (e?: Exercise) => void }) {
  const [name, setName] = useState(initialName);
  const [primary, setPrimary] = useState<MuscleGroup>('chest');
  const save = () => {
    const lower: MuscleGroup[] = ['quads', 'hamstrings', 'glutes', 'calves'];
    const ex = { name: name.trim(), primary, secondary: [], equipment: ['bodyweight' as const], region: primary === 'core' ? ('core' as const) : lower.includes(primary) ? ('lower' as const) : ('upper' as const), pattern: 'isolation' as const, compound: false };
    const id = useStore.getState().addCustomExercise(ex);
    onDone({ ...ex, id, custom: true });
  };
  return (
    <View className="mb-4 rounded-3xl border border-line bg-card p-4">
      <TextInput value={name} onChangeText={setName} placeholder="Exercise name" placeholderTextColor={C.faint} className="mb-3 h-12 rounded-xl bg-elevated px-3 text-[16px] text-ink" autoFocus />
      <View className="mb-2 flex-row flex-wrap">
        {(Object.keys(MUSCLE_LABEL) as MuscleGroup[]).map((m) => <Chip key={m} label={MUSCLE_LABEL[m]} selected={primary === m} onPress={() => setPrimary(m)} />)}
      </View>
      <Row className="gap-2">
        <Button label="Save" className="flex-1" disabled={!name.trim()} onPress={save} />
        <Button label="Cancel" variant="secondary" onPress={() => onDone()} />
      </Row>
    </View>
  );
}
