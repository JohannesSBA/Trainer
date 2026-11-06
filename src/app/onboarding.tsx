import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import Animated, { FadeInRight, FadeOutLeft } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { describeDays } from '@/domain/planner';
import { formatDistance } from '@/domain/units';
import {
  AboutSection,
  DEFAULT_DRAFT,
  EquipmentSection,
  ExperienceSection,
  GoalsSection,
  PreferencesSection,
  RunningSection,
  ScheduleSection,
  type Draft,
} from '@/features/profile-form';
import { supabaseConfigured } from '@/lib/supabase';
import { buildDemoData } from '@/state/seed';
import { useStore } from '@/state/store';
import { Button, success, tap } from '@/ui/primitives';
import { C } from '@/ui/theme';

const STEPS = [
  { title: 'About you', sub: 'Optional details help with pacing and estimates.', C: AboutSection },
  { title: 'Experience', sub: 'So progressions start at the right level.', C: ExperienceSection },
  { title: 'Your goals', sub: 'What are you training for?', C: GoalsSection },
  { title: 'Your week', sub: 'When can you train?', C: ScheduleSection },
  { title: 'Equipment', sub: 'Only exercises you can do will be planned.', C: EquipmentSection },
  { title: 'Running', sub: 'Your current base sets safe progression limits.', C: RunningSection },
  { title: 'Preferences', sub: 'Split, limitations and exercises to skip.', C: PreferencesSection },
] as const;

export default function Onboarding() {
  const router = useRouter();
  const complete = useStore((s) => s.completeOnboarding);
  const loadState = useStore((s) => s.loadState);
  const [step, setStep] = useState(-1);
  const [d, setD] = useState<Draft>(DEFAULT_DRAFT);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));

  const startDemo = () => {
    const demo = buildDemoData();
    loadState({ ...demo, onboarded: true, demo: true });
    success();
    router.replace('/');
  };

  if (step === -1) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <View className="flex-1 justify-between px-6 pb-6 pt-16">
          <View>
            <View className="mb-8 h-16 w-16 items-center justify-center rounded-2xl bg-accent">
              <Ionicons name="pulse" size={34} color={C.bg} />
            </View>
            <Text className="text-[44px] font-bold leading-[48px] tracking-tight text-ink">Train with{'\n'}a plan that{'\n'}adapts.</Text>
            <Text className="mt-4 text-[17px] leading-6 text-muted">Strength and running in one schedule. Log every set and kilometer, and get a coach that adjusts your week around how training is actually going — with your approval.</Text>
          </View>
          <View className="gap-3">
            <Button label="Set up my plan" size="lg" onPress={() => setStep(0)} />
            <Button label="Explore with demo data" variant="secondary" size="lg" onPress={startDemo} />
            {supabaseConfigured ? (
              <Pressable onPress={() => router.push('/auth')} className="items-center py-3" accessibilityRole="button">
                <Text className="text-[15px] text-muted">Already have an account? <Text className="font-semibold text-ink">Sign in</Text></Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const isReview = step === STEPS.length;
  const S = !isReview ? STEPS[step] : undefined;
  const canNext = step !== 0 || d.name.trim().length > 0;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
        <View className="flex-row items-center gap-3 px-5 pt-2">
          <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={12} onPress={() => { tap(); setStep(step - 1); }}>
            <Ionicons name="chevron-back" size={26} color={C.ink} />
          </Pressable>
          <View className="h-1.5 flex-1 overflow-hidden rounded-full bg-elevated">
            <View style={{ width: `${((step + 1) / (STEPS.length + 1)) * 100}%` }} className="h-full rounded-full bg-accent" />
          </View>
          <Text className="w-10 text-right text-[13px] text-muted">{step + 1}/{STEPS.length + 1}</Text>
        </View>
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Animated.View key={step} entering={FadeInRight.duration(220)} exiting={FadeOutLeft.duration(150)}>
            <Text className="text-[30px] font-bold tracking-tight text-ink">{S ? S.title : 'Ready to build'}</Text>
            <Text className="mb-4 mt-1 text-[15px] text-muted">{S ? S.sub : 'Here is what your first plan will be based on. You can change any of it later in Settings.'}</Text>
            {S ? <S.C d={d} set={set} /> : <Review d={d} />}
          </Animated.View>
        </ScrollView>
        <View className="px-5 pb-4">
          <Button
            label={isReview ? 'Build my plan' : 'Continue'}
            size="lg"
            disabled={!canNext}
            icon={isReview ? 'sparkles' : undefined}
            onPress={() => {
              if (!isReview) return setStep(step + 1);
              complete({ ...d, name: d.name.trim(), trainingDaysPerWeek: new Set([...d.liftDays, ...d.runDays]).size || d.trainingDaysPerWeek });
              success();
              router.replace('/');
            }}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Review({ d }: { d: Draft }) {
  const rows: [string, string][] = [
    ['Goals', d.goals.join(', ').replace(/_/g, ' ')],
    ['Experience', d.experience],
    ['Lifting', d.liftDays.length ? describeDays(d.liftDays) : '—'],
    ['Running', d.runDays.length ? describeDays(d.runDays) : '—'],
    ['Session length', `${d.sessionMinutes} min`],
    ['Weekly running', formatDistance(d.weeklyRunKm, d.units, 0)],
    ['Race goal', d.raceGoal ? `${d.raceGoal.name}${d.raceGoal.date ? ` on ${d.raceGoal.date}` : ''}` : 'None'],
    ['Equipment', `${d.equipment.length} types`],
  ];
  return (
    <View className="mt-2 rounded-3xl border border-line bg-card px-4">
      {rows.map(([k, v], i) => (
        <View key={k} className={`flex-row justify-between py-3.5 ${i ? 'border-t border-line' : ''}`}>
          <Text className="text-[15px] text-muted">{k}</Text>
          <Text className="max-w-[60%] text-right text-[15px] font-medium capitalize text-ink">{v}</Text>
        </View>
      ))}
    </View>
  );
}
