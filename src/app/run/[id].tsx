import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert, Platform, Text, View } from 'react-native';

import { newPRsFor } from '@/domain/analytics';
import { formatDayLabel, localDate } from '@/domain/dates';
import { RUN_TITLE } from '@/domain/planner';
import { distLabel, formatDistance, formatDuration, formatPace } from '@/domain/units';
import { useStore } from '@/state/store';
import { RouteMap } from '@/ui/RouteMap';
import { BarChart } from '@/ui/charts';
import { Banner, Button, Card, IconButton, Row, Screen, Section, Stat } from '@/ui/primitives';
import { C } from '@/ui/theme';

const PR_NAMES: Record<string, string> = { '1': '1 km', '5': '5K', '10': '10K', '21.0975': 'Half marathon', '42.195': 'Marathon' };

export default function RunDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const r = useStore((s) => s.runs.find((x) => x.id === id));
  const workouts = useStore((s) => s.workouts);
  const runs = useStore((s) => s.runs);
  const units = useStore((s) => s.profile?.units ?? 'metric');
  if (!r) {
    return (
      <Screen>
        <Row className="mt-2"><IconButton icon="chevron-back" label="Back" onPress={() => router.back()} /></Row>
        <Text className="mt-4 text-muted">Run not found.</Text>
      </Screen>
    );
  }
  const prs = newPRsFor(r.id, workouts, runs);
  const pace = r.distanceKm > 0 ? r.durationSec / r.distanceKm : undefined;
  const del = () => {
    const go = () => { useStore.getState().deleteRun(r.id); router.back(); };
    if (Platform.OS === 'web') return go();
    Alert.alert('Delete run?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: go }]);
  };
  const full = (r.splits ?? []).filter((s) => s.distanceKm >= 0.99);
  return (
    <Screen>
      <Row className="mb-4 mt-2 justify-between">
        <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <IconButton icon="trash-outline" label="Delete run" color={C.danger} onPress={del} />
      </Row>
      <Text className="text-[13px] font-semibold uppercase tracking-widest text-run">{formatDayLabel(localDate(r.startedAt))} · {r.source === 'gps' ? 'GPS' : r.source === 'treadmill' ? 'Treadmill' : 'Manual'}</Text>
      <Text className="mb-4 mt-1 text-[32px] font-bold tracking-tight text-ink">{RUN_TITLE[r.runType]}</Text>
      {r.route?.length ? <RouteMap points={r.route} height={230} /> : null}
      <Card className="my-4">
        <Row className="justify-between">
          <Stat small label="Distance" value={formatDistance(r.distanceKm, units).split(' ')[0]} unit={distLabel(units)} color={C.run} />
          <Stat small label="Time" value={formatDuration(r.durationSec)} />
          <Stat small label="Pace" value={formatPace(pace, units, false)} unit={`/${distLabel(units)}`} />
        </Row>
        <View className="my-3 h-px bg-line" />
        <Row className="justify-between">
          <Stat small label="Elevation" value={r.elevationGainM !== undefined ? String(Math.round(units === 'metric' ? r.elevationGainM : r.elevationGainM * 3.281)) : '—'} unit={r.elevationGainM !== undefined ? (units === 'metric' ? 'm' : 'ft') : undefined} />
          <Stat small label="RPE" value={r.rpe ? String(r.rpe) : '—'} />
          <Stat small label="Calories*" value={r.caloriesEst ? String(r.caloriesEst) : '—'} unit="kcal" />
        </Row>
        <Text className="mt-2 text-[11px] text-faint">*Estimated from distance and body weight.</Text>
      </Card>
      {prs.map((p) => (
        <Banner key={p.key} tone="ok" icon="trophy" text={`New best ${PR_NAMES[String(p.distanceKm)] ?? `${p.distanceKm} km`}: ${formatDuration(p.value)}`} />
      ))}
      {full.length ? (
        <Section title={`Splits (${distLabel(units)})`}>
          <Card>
            <BarChart data={full.map((s) => ({ label: String(s.index), value: s.seconds }))} color={C.run} format={(v) => formatDuration(v)} height={140} />
          </Card>
        </Section>
      ) : null}
      {r.notes ? <Banner text={r.notes} /> : null}
      <Button label="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      {full.length ? (
        <Row className="mt-3 justify-center gap-1">
          <Ionicons name="information-circle-outline" size={14} color={C.faint} />
          <Text className="text-[12px] text-faint">Splits show time per {distLabel(units)}; lower is faster.</Text>
        </Row>
      ) : null}
    </Screen>
  );
}
