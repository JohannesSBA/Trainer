import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, View } from 'react-native';

import { startOfWeek, today, addDays } from '@/domain/dates';
import { AboutSection, EquipmentSection, ExperienceSection, GoalsSection, PreferencesSection, RunningSection, ScheduleSection, DEFAULT_DRAFT, type Draft } from '@/features/profile-form';
import { useStore } from '@/state/store';
import { Button, IconButton, Row, Screen, Section, Title, success } from '@/ui/primitives';
import { C } from '@/ui/theme';

export default function EditProfile() {
  const profile = useStore((s) => s.profile);
  const [d, setD] = useState<Draft>(profile ?? DEFAULT_DRAFT);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));

  const save = (regen: boolean) => {
    const st = useStore.getState();
    st.updateProfile({ ...d, trainingDaysPerWeek: new Set([...d.liftDays, ...d.runDays]).size });
    if (regen) {
      const ws = startOfWeek(today());
      st.regenerateWeek(ws, today());
      st.regenerateWeek(addDays(ws, 7));
    }
    success();
    router.back();
  };

  const onSave = () => {
    if (Platform.OS === 'web') return save(true);
    Alert.alert('Update your plan?', 'Rebuild planned sessions from today using the new profile? Completed and custom sessions are kept.', [
      { text: 'Just save profile', onPress: () => save(false) },
      { text: 'Save & rebuild plan', onPress: () => save(true) },
    ]);
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <Screen>
        <Row className="mt-2"><IconButton icon="chevron-back" label="Back" onPress={() => router.back()} /></Row>
        <Title>Training profile</Title>
        <Section title="About you"><AboutSection d={d} set={set} /></Section>
        <Section title="Experience"><ExperienceSection d={d} set={set} /></Section>
        <Section title="Goals"><GoalsSection d={d} set={set} /></Section>
        <Section title="Schedule"><ScheduleSection d={d} set={set} /></Section>
        <Section title="Equipment"><EquipmentSection d={d} set={set} /></Section>
        <Section title="Running"><RunningSection d={d} set={set} /></Section>
        <Section title="Preferences"><PreferencesSection d={d} set={set} /></Section>
        <View className="h-2" />
        <Button label="Save" size="lg" onPress={onSave} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
