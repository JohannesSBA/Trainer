import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { today } from '@/domain/dates';
import { useStore } from '@/state/store';
import { Banner, Button, Chip, Field, IconButton, Row, Screen, Title, tap } from '@/ui/primitives';
import { C } from '@/ui/theme';

function Scale({ label, value, onChange, low, high }: { label: string; value: number; onChange: (v: number) => void; low: string; high: string }) {
  return (
    <View className="mb-5">
      <Text className="mb-2 text-[16px] font-semibold text-ink">{label}</Text>
      <Row className="gap-2">
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => { tap(); onChange(n); }} accessibilityRole="button" accessibilityLabel={`${label} ${n}`} accessibilityState={{ selected: value === n }} className={`h-12 flex-1 items-center justify-center rounded-xl ${value === n ? 'bg-recover' : 'bg-elevated'}`}>
            <Text className={`text-[16px] font-bold ${value === n ? 'text-bg' : 'text-ink'}`}>{n}</Text>
          </Pressable>
        ))}
      </Row>
      <Row className="mt-1 justify-between"><Text className="text-[12px] text-faint">{low}</Text><Text className="text-[12px] text-faint">{high}</Text></Row>
    </View>
  );
}

const AREAS = ['Knee', 'Lower back', 'Shoulder', 'Hip', 'Ankle', 'Achilles', 'Shin', 'Hamstring', 'Elbow', 'Other'];

export default function CheckIn() {
  const existing = useStore((s) => s.recovery.find((r) => r.date === today()));
  const save = useStore((s) => s.saveRecovery);
  const [energy, setEnergy] = useState(existing?.energy ?? 3);
  const [soreness, setSoreness] = useState(existing?.soreness ?? 2);
  const [sleep, setSleep] = useState(existing?.sleep ?? 3);
  const [stress, setStress] = useState(existing?.stress ?? 2);
  const [painArea, setPainArea] = useState<string | undefined>(existing?.pain?.area);
  const [painSev, setPainSev] = useState(existing?.pain?.severity ?? 3);
  const [notes, setNotes] = useState(existing?.notes ?? '');

  return (
    <Screen edges={['top', 'bottom']}>
      <Row className="mt-2 justify-end"><IconButton icon="close" label="Close" onPress={() => router.back()} /></Row>
      <Title sub="Daily check-in">How are you feeling?</Title>
      <Scale label="Energy" value={energy} onChange={setEnergy} low="Drained" high="Great" />
      <Scale label="Muscle soreness" value={soreness} onChange={setSoreness} low="None" high="Very sore" />
      <Scale label="Sleep quality" value={sleep} onChange={setSleep} low="Poor" high="Excellent" />
      <Scale label="Stress" value={stress} onChange={setStress} low="Calm" high="High" />
      <Text className="mb-2 text-[16px] font-semibold text-ink">Any pain? (not normal soreness)</Text>
      <View className="flex-row flex-wrap">
        <Chip label="No pain" selected={!painArea} onPress={() => setPainArea(undefined)} color={C.ok} />
        {AREAS.map((a) => <Chip key={a} label={a} selected={painArea === a} color={C.danger} onPress={() => setPainArea(a)} />)}
      </View>
      {painArea ? (
        <View className="mb-4 mt-2">
          <Text className="mb-2 text-[14px] text-muted">Severity: {painSev}/10</Text>
          <View className="flex-row flex-wrap gap-1.5">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <Pressable key={n} onPress={() => { tap(); setPainSev(n); }} accessibilityRole="button" accessibilityLabel={`Pain ${n}`} className={`h-10 w-[8.5%] min-w-[30px] items-center justify-center rounded-lg ${painSev === n ? 'bg-danger' : 'bg-elevated'}`}>
                <Text className={`font-semibold ${painSev === n ? 'text-bg' : 'text-ink'}`}>{n}</Text>
              </Pressable>
            ))}
          </View>
          {painSev >= 7 ? <View className="mt-3"><Banner tone="danger" text="Significant pain is a reason to stop and get assessed by a doctor or physiotherapist. Your coach won’t program hard sessions through it." /></View> : null}
        </View>
      ) : null}
      <Field label="Notes" value={notes} onChangeText={setNotes} placeholder="Optional" multiline />
      <Button
        label="Save check-in"
        size="lg"
        onPress={() => {
          save({ date: today(), energy, soreness, sleep, stress, pain: painArea ? { area: painArea, severity: painSev } : undefined, notes: notes.trim() || undefined });
          router.back();
        }}
      />
    </Screen>
  );
}
