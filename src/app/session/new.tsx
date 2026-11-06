import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { formatDayLabel, startOfWeek, today, weekDates } from '@/domain/dates';
import { buildRun, buildStrength, FOCUS_TITLE, RUN_TITLE } from '@/domain/planner';
import type { RunType, StrengthFocus } from '@/domain/types';
import { displayToKm } from '@/domain/units';
import { guardCtx, useStore } from '@/state/store';
import { Button, Chip, IconButton, Row, Screen, Section, Segmented, Stepper, Title } from '@/ui/primitives';
import { C } from '@/ui/theme';

export default function NewSession() {
  const { weekStart } = useLocalSearchParams<{ weekStart?: string }>();
  const t = today();
  const ws = weekStart ?? startOfWeek(t);
  const dates = weekDates(ws).filter((d) => d >= t);
  const [date, setDate] = useState(dates[0] ?? t);
  const [kind, setKind] = useState<'strength' | 'run' | 'rest' | 'mobility'>('strength');
  const [focus, setFocus] = useState<StrengthFocus>('upper');
  const [runType, setRunType] = useState<RunType>('easy');
  const units = useStore((s) => s.profile?.units ?? 'metric');
  const templates = useStore((s) => s.templates);
  const [templateId, setTemplateId] = useState<string | undefined>();
  const [dist, setDist] = useState(units === 'metric' ? 5 : 3);
  const [minutes, setMinutes] = useState(20);

  const save = () => {
    const st = useStore.getState();
    const p = st.profile!;
    if (kind === 'strength') {
      const tpl = templates.find((x) => x.id === templateId);
      const exercises = tpl?.exercises ?? buildStrength(focus, p, guardCtx(st));
      st.addSession({ date, kind, title: tpl?.name ?? FOCUS_TITLE[focus], strength: { focus: tpl?.focus ?? focus, exercises } });
    } else if (kind === 'run') {
      st.addSession({ date, kind, title: RUN_TITLE[runType], run: buildRun(runType, displayToKm(dist, units), p) });
    } else if (kind === 'mobility') {
      st.addSession({ date, kind, title: 'Mobility', notes: `${minutes} min mobility and stretching`, estMinutes: minutes });
    } else {
      st.addRestDay(date);
    }
    router.back();
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <Row className="mt-2 justify-end"><IconButton icon="close" label="Close" onPress={() => router.back()} /></Row>
      <Title>Add session</Title>
      <Section title="Day">
        <View className="flex-row flex-wrap">{dates.map((d) => <Chip key={d} label={formatDayLabel(d)} selected={d === date} onPress={() => setDate(d)} />)}</View>
      </Section>
      <Section title="Type">
        <Segmented options={[{ value: 'strength', label: 'Lift' }, { value: 'run', label: 'Run' }, { value: 'mobility', label: 'Mobility' }, { value: 'rest', label: 'Rest' }]} value={kind} onChange={setKind} />
      </Section>
      {kind === 'strength' ? (
        <Section title="Focus">
          <View className="flex-row flex-wrap">{(Object.keys(FOCUS_TITLE) as StrengthFocus[]).map((f) => <Chip key={f} label={FOCUS_TITLE[f]} selected={!templateId && focus === f} onPress={() => { setFocus(f); setTemplateId(undefined); }} />)}</View>
          {templates.length ? <Text className="mb-2 mt-3 text-[13px] text-muted">Or from a template</Text> : null}
          <View className="flex-row flex-wrap">{templates.map((tp) => <Chip key={tp.id} label={tp.name} color={C.recover} selected={templateId === tp.id} onPress={() => setTemplateId(tp.id)} />)}</View>
        </Section>
      ) : null}
      {kind === 'run' ? (
        <Section title="Run">
          <View className="flex-row flex-wrap">{(Object.keys(RUN_TITLE) as RunType[]).map((r) => <Chip key={r} label={RUN_TITLE[r]} color={C.run} selected={runType === r} onPress={() => setRunType(r)} />)}</View>
          <View className="mt-2"><Stepper label="distance" value={dist} step={0.5} min={1} max={42} onChange={setDist} format={(v) => `${v} ${units === 'metric' ? 'km' : 'mi'}`} /></View>
        </Section>
      ) : null}
      {kind === 'mobility' ? <Section title="Duration"><Stepper label="minutes" value={minutes} step={5} min={5} max={90} onChange={setMinutes} format={(v) => `${v} min`} /></Section> : null}
      <Button label="Add to plan" size="lg" onPress={save} />
    </Screen>
  );
}
