import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import {
  adherence,
  computePRs,
  exerciseProgress,
  lastNWeeks,
  muscleDistribution,
  recoveryTrend,
  weekStreak,
  weeklyAvgPace,
  weeklyKm,
  weeklyMinutes,
  weeklyRuns,
  weeklyVolume,
  weeklyWorkouts,
} from '@/domain/analytics';
import { addDays, parseISODate, startOfWeek, today } from '@/domain/dates';
import { exerciseName, MUSCLE_LABEL } from '@/domain/exercises';
import { deterministicReview } from '@/domain/review';
import type { MuscleGroup } from '@/domain/types';
import { formatDuration, formatPace, formatWeight, kgToDisplay, kmToDisplay, distLabel, weightLabel } from '@/domain/units';
import { aiAvailability, aiWeeklyReview } from '@/lib/ai';
import { useStore } from '@/state/store';
import { BarChart, HBars, LineChart } from '@/ui/charts';
import { Banner, Button, Card, Chip, Row, Screen, Section, Segmented, Stat, Title } from '@/ui/primitives';
import { C } from '@/ui/theme';

const RANGES = { '8': 8, '12': 12, '26': 26 } as const;
const PR_NAMES: Record<string, string> = { '1': '1 km', '5': '5K', '10': '10K', '21.0975': 'Half', '42.195': 'Marathon' };

export default function Progress() {
  const [range, setRange] = useState<keyof typeof RANGES>('8');
  const units = useStore((s) => s.profile?.units ?? 'metric');
  const workouts = useStore((s) => s.workouts);
  const runs = useStore((s) => s.runs);
  const sessions = useStore((s) => s.sessions);
  const recovery = useStore((s) => s.recovery);
  const weeks = useMemo(() => lastNWeeks(RANGES[range]), [range]);
  const label = (w: string) => { const d = parseISODate(w); return `${d.getMonth() + 1}/${d.getDate()}`; };

  const data = useMemo(() => {
    const vol = weeklyVolume(workouts, weeks);
    const freq = weeklyWorkouts(workouts, weeks);
    const km = weeklyKm(runs, weeks);
    const rfreq = weeklyRuns(runs, weeks);
    const pace = weeklyAvgPace(runs, weeks);
    const mins = weeklyMinutes(workouts, runs, weeks);
    const adh = weeks.map((w) => ({ w, a: adherence(sessions, w, addDays(w, 6)) }));
    const prs = computePRs(workouts, runs);
    const dist = muscleDistribution(workouts, weeks[0]);
    return { vol, freq, km, rfreq, pace, mins, adh, prs, dist };
  }, [workouts, runs, sessions, weeks]);

  const topLifts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const w of workouts) for (const e of w.exercises) counts.set(e.exerciseId, (counts.get(e.exerciseId) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id]) => id);
  }, [workouts]);
  const [lift, setLift] = useState<string | undefined>();
  const liftId = lift ?? topLifts[0];
  const liftSeries = liftId ? exerciseProgress(liftId, workouts).map((p) => ({ label: p.date.slice(5), value: kgToDisplay(p.e1rm, units) })) : [];

  const totalKm = data.km.reduce((a, b) => a + b.value, 0);
  const totalVol = data.vol.reduce((a, b) => a + b.value, 0);
  const totalMin = data.mins.reduce((a, b) => a + b.value, 0);
  const adhAll = adherence(sessions, weeks[0], today());
  const streak = weekStreak(workouts, runs);
  const strengthPRs = data.prs.filter((p) => p.kind === 'e1rm').sort((a, b) => b.achievedAt.localeCompare(a.achievedAt)).slice(0, 6);
  const runPRs = data.prs.filter((p) => p.kind === 'run_best').sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
  const ready = recoveryTrend(recovery, 28).map((r) => ({ label: r.date.slice(5), value: Math.round(r.readiness * 100) }));
  const muscles = (Object.entries(data.dist) as [MuscleGroup, number][]).sort((a, b) => b[1] - a[1]).map(([m, v]) => ({ label: MUSCLE_LABEL[m], value: v }));

  return (
    <Screen>
      <Title>Progress</Title>
      <Segmented options={[{ value: '8', label: '8 weeks' }, { value: '12', label: '12 weeks' }, { value: '26', label: '6 months' }]} value={range} onChange={setRange} />
      <View className="h-5" />

      <WeeklyReviewCard />

      <Section title="Overview">
        <Card className="mb-3">
          <Row className="justify-between">
            <Stat small label="Adherence" value={`${Math.round(adhAll.rate * 100)}%`} color={C.accent} />
            <Stat small label="Training" value={`${Math.floor(totalMin / 60)}h ${Math.round(totalMin % 60)}m`} />
            <Stat small label="Week streak" value={String(streak)} />
          </Row>
        </Card>
        <Card>
          <Text className="mb-1 text-[14px] font-semibold text-ink">Planned vs completed sessions</Text>
          <BarChart data={data.adh.map(({ w, a }) => ({ label: label(w), value: a.completed + a.partial, secondary: a.planned }))} color={C.accent} />
        </Card>
      </Section>

      <Section title="Strength">
        <Card className="mb-3">
          <Row className="mb-2 justify-between">
            <Text className="text-[14px] font-semibold text-ink">Weekly volume</Text>
            <Text className="text-[13px] text-muted">{formatWeight(totalVol, units)} total</Text>
          </Row>
          <BarChart data={data.vol.map((v) => ({ label: label(v.weekStart), value: kgToDisplay(v.value, units) }))} format={(v) => `${(v / 1000).toFixed(1)}k ${weightLabel(units)}`} />
        </Card>
        <Card className="mb-3">
          <Text className="mb-1 text-[14px] font-semibold text-ink">Workouts per week</Text>
          <BarChart data={data.freq.map((v) => ({ label: label(v.weekStart), value: v.value }))} height={110} />
        </Card>
        {topLifts.length ? (
          <Card className="mb-3">
            <Text className="mb-2 text-[14px] font-semibold text-ink">Estimated 1RM</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-2">
              {topLifts.map((id) => <Chip key={id} label={exerciseName(id)} selected={id === liftId} onPress={() => setLift(id)} />)}
            </ScrollView>
            <LineChart data={liftSeries} format={(v) => `${Math.round(v)} ${weightLabel(units)}`} />
          </Card>
        ) : null}
        {muscles.length ? (
          <Card className="mb-3">
            <Text className="mb-3 text-[14px] font-semibold text-ink">Sets by muscle group</Text>
            <HBars data={muscles} />
          </Card>
        ) : null}
        {strengthPRs.length ? (
          <Card>
            <Text className="mb-2 text-[14px] font-semibold text-ink">Personal records (e1RM)</Text>
            {strengthPRs.map((p) => (
              <Row key={p.key} className="justify-between border-t border-line py-2.5">
                <Row className="flex-1 gap-2"><Ionicons name="trophy-outline" size={15} color={C.accent} /><Text className="text-[15px] text-ink">{exerciseName(p.exerciseId ?? '')}</Text></Row>
                <Text className="text-[15px] font-semibold text-ink">{formatWeight(p.value, units)}</Text>
              </Row>
            ))}
          </Card>
        ) : null}
      </Section>

      <Section title="Running">
        <Card className="mb-3">
          <Row className="mb-2 justify-between">
            <Text className="text-[14px] font-semibold text-ink">Weekly distance</Text>
            <Text className="text-[13px] text-muted">{kmToDisplay(totalKm, units).toFixed(0)} {distLabel(units)} total</Text>
          </Row>
          <BarChart data={data.km.map((v) => ({ label: label(v.weekStart), value: kmToDisplay(v.value, units) }))} color={C.run} format={(v) => `${v.toFixed(1)} ${distLabel(units)}`} />
        </Card>
        <Card className="mb-3">
          <Text className="mb-1 text-[14px] font-semibold text-ink">Average pace</Text>
          <LineChart data={data.pace.map((v) => ({ label: label(v.weekStart), value: v.value }))} color={C.run} invert format={(v) => formatPace(v, units)} />
        </Card>
        <Card className="mb-3">
          <Text className="mb-1 text-[14px] font-semibold text-ink">Runs per week</Text>
          <BarChart data={data.rfreq.map((v) => ({ label: label(v.weekStart), value: v.value }))} color={C.run} height={110} />
        </Card>
        {runPRs.length ? (
          <Card>
            <Text className="mb-2 text-[14px] font-semibold text-ink">Personal bests</Text>
            {runPRs.map((p) => (
              <Row key={p.key} className="justify-between border-t border-line py-2.5">
                <Text className="text-[15px] text-ink">{PR_NAMES[String(p.distanceKm)] ?? `${p.distanceKm} km`}</Text>
                <Text className="text-[15px] font-semibold text-ink">{formatDuration(p.value)}</Text>
              </Row>
            ))}
          </Card>
        ) : null}
      </Section>

      <Section title="Recovery">
        <Card>
          <Text className="mb-1 text-[14px] font-semibold text-ink">Readiness (from your check-ins)</Text>
          <LineChart data={ready} color={C.recover} format={(v) => `${v}%`} />
        </Card>
      </Section>
    </Screen>
  );
}

function WeeklyReviewCard() {
  const reviews = useStore((s) => s.reviews);
  const sessions = useStore((s) => s.sessions);
  const workouts = useStore((s) => s.workouts);
  const runs = useStore((s) => s.runs);
  const recovery = useStore((s) => s.recovery);
  const saveReview = useStore((s) => s.saveReview);
  const units = useStore((s) => s.profile?.units ?? 'metric');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | undefined>();
  const lastWeek = addDays(startOfWeek(today()), -7);
  const existing = reviews.find((r) => r.weekStart === lastWeek);
  const review = existing ?? { ...deterministicReview(lastWeek, { sessions, workouts, runs, recovery }, units), source: 'deterministic' as const, weekStart: lastWeek, createdAt: '' };

  const generate = async () => {
    setBusy(true);
    setNote(undefined);
    try {
      const ai = await aiAvailability();
      if (!ai.ok) throw new Error(ai.reason);
      const r = await aiWeeklyReview();
      saveReview({ ...r, weekStart: lastWeek, source: 'ai', createdAt: new Date().toISOString() });
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'AI unavailable');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Last week’s review">
      <Card>
        <Row className="mb-2 gap-2">
          <Ionicons name={review.source === 'ai' ? 'sparkles' : 'analytics-outline'} size={16} color={C.accent} />
          <Text className="flex-1 text-[17px] font-bold text-ink">{review.headline}</Text>
        </Row>
        <List title="Improved" items={review.improved} color={C.ok} icon="trending-up" />
        <List title="Needs attention" items={review.attention} color={C.warn} icon="alert-circle-outline" />
        <List title="Next week" items={review.nextWeek} color={C.recover} icon="arrow-forward-circle-outline" />
        {note ? <Banner tone="info" text={note} /> : null}
        {review.source !== 'ai' ? <Button label="Get AI review" icon="sparkles" variant="secondary" size="sm" loading={busy} onPress={generate} className="mt-2" /> : null}
      </Card>
    </Section>
  );
}

function List({ title, items, color, icon }: { title: string; items: string[]; color: string; icon: React.ComponentProps<typeof Ionicons>['name'] }) {
  if (!items.length) return null;
  return (
    <View className="mt-2">
      <Text style={{ color }} className="mb-1 text-[12px] font-semibold uppercase tracking-wider">{title}</Text>
      {items.map((t, i) => (
        <Row key={i} className="mb-1 items-start gap-2">
          <Ionicons name={icon} size={14} color={color} style={{ marginTop: 3 }} />
          <Text className="flex-1 text-[14px] leading-5 text-ink">{t}</Text>
        </Row>
      ))}
    </View>
  );
}
