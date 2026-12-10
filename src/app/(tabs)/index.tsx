import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { adherence, dayStreak } from '@/domain/analytics';
import { formatDayLabel, startOfWeek, today, weekDates, localDate } from '@/domain/dates';
import { exerciseName } from '@/domain/exercises';
import { activePain, readiness } from '@/domain/guardrails';
import { painProposal } from '@/domain/pain';
import { proposeReschedule } from '@/domain/reschedule';
import type { ScheduledSession } from '@/domain/types';
import { formatDistance, formatWeight, paceRange } from '@/domain/units';
import { reviewProposal, startBlankWorkout, startSession } from '@/features/actions';
import { selectActiveWorkout, useStore } from '@/state/store';
import { Ring } from '@/ui/charts';
import { SessionRow, WeekStrip, kindIcon } from '@/ui/fitness';
import { Banner, Button, Card, IconButton, Row, Screen, Section, Stat } from '@/ui/primitives';
import { C, kindColor } from '@/ui/theme';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Home() {
  const router = useRouter();
  const t = today();
  const profile = useStore((s) => s.profile);
  const sessions = useStore((s) => s.sessions);
  const workouts = useStore((s) => s.workouts);
  const runs = useStore((s) => s.runs);
  const recovery = useStore((s) => s.recovery);
  const recs = useStore((s) => s.recommendations);
  const active = useStore(selectActiveWorkout);
  const ensure = useStore((s) => s.ensurePlannedThrough);
  const units = profile?.units ?? 'metric';
  const [selected, setSelected] = useState(t);

  useEffect(() => ensure(t), [ensure, t]);

  const week = weekDates(startOfWeek(t));
  const daySessions = sessions.filter((s) => s.date === selected);
  const ad = adherence(sessions, week[0], week[6]);
  const weekKm = runs.filter((r) => localDate(r.startedAt) >= week[0]).reduce((a, r) => a + r.distanceKm, 0);
  const plannedKm = sessions.filter((s) => s.date >= week[0] && s.date <= week[6] && s.kind === 'run' && s.status !== 'skipped').reduce((a, s) => a + (s.run?.distanceKm ?? 0), 0);
  const streak = dayStreak(workouts, runs, t);
  const ready = readiness(recovery, t);
  const pain = activePain(recovery, t);
  const profileForPain = profile;
  const painFix = useMemo(
    () => (pain && profileForPain ? painProposal(sessions, { profile: profileForPain, runs, workouts, recovery, date: t }) : undefined),
    [pain, profileForPain, sessions, runs, workouts, recovery, t],
  );
  const checkedIn = recovery.some((r) => r.date === t);
  const pending = recs.filter((r) => r.status === 'pending');
  const missed = useMemo(() => proposeReschedule({ sessions, fromDate: t }), [sessions, t]);
  const missedCount = missed?.changes.length ?? 0;

  return (
    <Screen>
      <Row className="mb-5 mt-2 justify-between">
        <View>
          <Text className="text-[15px] text-muted">{greeting()}</Text>
          <Text className="text-[28px] font-bold tracking-tight text-ink">{profile?.name || 'Athlete'}</Text>
        </View>
        <IconButton icon="person-circle-outline" label="Settings and profile" size={26} onPress={() => router.push('/settings')} />
      </Row>

      {active && !active.endedAt ? (
        <Card className="mb-4 border-accent/50" onPress={() => router.push(`/workout/${active.id}`)} accessibilityLabel="Resume workout">
          <Row className="gap-3">
            <Ionicons name="play-circle" size={30} color={C.accent} />
            <View className="flex-1">
              <Text className="text-[16px] font-semibold text-ink">Workout in progress</Text>
              <Text className="text-[13px] text-muted">{active.title} · tap to resume</Text>
            </View>
          </Row>
        </Card>
      ) : null}

      <WeekStrip dates={week} sessions={sessions} selected={selected} onSelect={setSelected} />

      <View className="mt-5">
        <Text className="mb-3 text-[13px] font-semibold uppercase tracking-widest text-muted">{formatDayLabel(selected)}</Text>
        {daySessions.length === 0 ? (
          <Card><Text className="text-[15px] text-muted">Nothing scheduled.</Text></Card>
        ) : (
          daySessions.map((s, i) => (
            <Animated.View key={s.id} entering={FadeInDown.delay(i * 60).duration(250)}>
              {selected === t && s.status === 'planned' && s.kind !== 'rest' ? <TodayCard s={s} units={units} /> : <SessionRow s={s} units={units} onPress={() => router.push(`/session/${s.id}`)} />}
            </Animated.View>
          ))
        )}
      </View>

      {pain ? (
        <View className="mb-3">
          <Banner tone={pain.severity >= 7 ? 'danger' : 'warn'} text={`You reported ${pain.area} pain (${pain.severity}/10). Don't train through sharp or worsening pain — get it checked if it persists.`} />
          {painFix ? <Button label="Adjust my plan around it" icon="bandage-outline" variant="secondary" size="sm" onPress={() => reviewProposal(painFix)} /> : null}
        </View>
      ) : null}
      {missedCount > 0 ? (
        <Card className="mb-3 mt-1" onPress={() => missed && reviewProposal(missed)} accessibilityLabel="Reschedule missed sessions">
          <Row className="gap-3">
            <Ionicons name="calendar-clear-outline" size={22} color={C.warn} />
            <Text className="flex-1 text-[15px] text-ink">{missedCount} missed session{missedCount > 1 ? 's' : ''} this week. Rebalance the rest of the week?</Text>
            <Ionicons name="chevron-forward" size={18} color={C.faint} />
          </Row>
        </Card>
      ) : null}
      {pending.length ? (
        <Card className="mb-3" onPress={() => router.push(`/proposal/${pending[0].id}`)} accessibilityLabel="Review pending suggestion">
          <Row className="gap-3">
            <Ionicons name="sparkles" size={20} color={C.accent} />
            <Text className="flex-1 text-[15px] text-ink">{pending.length} plan suggestion{pending.length > 1 ? 's' : ''} waiting for review</Text>
            <Ionicons name="chevron-forward" size={18} color={C.faint} />
          </Row>
        </Card>
      ) : null}

      <Section title="This week">
        <Card>
          <Row className="gap-5">
            <Ring progress={ad.planned ? ad.rate : 0} size={84} stroke={9}>
              <Text className="text-[20px] font-bold text-ink">{Math.round(ad.rate * 100)}%</Text>
            </Ring>
            <View className="flex-1 gap-3">
              <Row className="justify-between">
                <Stat small label="Sessions" value={`${ad.completed}/${ad.planned}`} unit={ad.partial ? `+${ad.partial} partial` : undefined} />
                <Stat small label="Streak" value={String(streak)} unit={streak === 1 ? 'day' : 'days'} />
              </Row>
              <Stat small label="Running" value={formatDistance(weekKm, units, 1).split(' ')[0]} unit={`/ ${formatDistance(plannedKm, units, 1)}`} color={C.run} />
            </View>
          </Row>
        </Card>
      </Section>

      <Section title="Recovery">
        <Card onPress={() => router.push('/checkin')} accessibilityLabel="Daily check-in">
          <Row className="gap-3">
            <View style={{ backgroundColor: `${C.recover}22` }} className="h-11 w-11 items-center justify-center rounded-xl">
              <Ionicons name="heart-outline" size={22} color={C.recover} />
            </View>
            <View className="flex-1">
              <Text className="text-[16px] font-semibold text-ink">{checkedIn ? 'Checked in today' : 'How are you feeling?'}</Text>
              <Text className="text-[13px] text-muted">{ready !== undefined ? `Readiness ${Math.round(ready * 100)}% · ` : ''}{checkedIn ? 'Tap to update' : 'Energy, soreness, sleep — 15 seconds'}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={C.faint} />
          </Row>
        </Card>
      </Section>

      <Section title="Quick start">
        <Row className="gap-3">
          <Button label="Workout" icon="barbell-outline" variant="secondary" className="flex-1" onPress={() => startBlankWorkout()} />
          <Button label="Run" icon="walk-outline" variant="secondary" className="flex-1" onPress={() => router.push('/run/live')} />
        </Row>
      </Section>
    </Screen>
  );
}

function TodayCard({ s, units }: { s: ScheduledSession; units: 'metric' | 'imperial' }) {
  const router = useRouter();
  const color = kindColor(s.kind);
  return (
    <View style={{ borderColor: `${color}55` }} className="mb-3 overflow-hidden rounded-3xl border bg-card">
      <View style={{ backgroundColor: `${color}14` }} className="p-4">
        <Row className="gap-2">
          <Ionicons name={kindIcon(s)} size={18} color={color} />
          <Text style={{ color }} className="text-[13px] font-semibold uppercase tracking-wider">{s.kind === 'run' ? s.run?.runType : s.strength?.focus} · {s.source === 'manual' ? 'Custom' : 'Plan'}</Text>
        </Row>
        <Text className="mt-2 text-[26px] font-bold tracking-tight text-ink">{s.title}</Text>
        {s.kind === 'run' && s.run ? (
          <Row className="mt-3 gap-6">
            {s.run.distanceKm ? <Stat small label="Distance" value={formatDistance(s.run.distanceKm, units, 1).split(' ')[0]} unit={units === 'metric' ? 'km' : 'mi'} /> : null}
            <Stat small label="Pace" value={paceRange(s.run.paceMinSecPerKm, s.run.paceMaxSecPerKm, units)?.split(' ')[0] ?? '—'} unit={units === 'metric' ? '/km' : '/mi'} />
          </Row>
        ) : null}
      </View>
      <View className="p-4 pt-3">
        {s.kind === 'strength' && s.strength ? (
          <View className="mb-3 gap-1.5">
            {s.strength.exercises.slice(0, 5).map((e) => (
              <Row key={e.exerciseId} className="justify-between">
                <Text className="text-[15px] text-ink">{exerciseName(e.exerciseId)}</Text>
                <Text style={{ fontVariant: ['tabular-nums'] }} className="text-[14px] text-muted">{e.sets} × {e.repsMin}–{e.repsMax}{e.targetWeightKg ? ` · ${formatWeight(e.targetWeightKg, units)}` : ''}</Text>
              </Row>
            ))}
            {s.strength.exercises.length > 5 ? <Text className="text-[13px] text-faint">+{s.strength.exercises.length - 5} more</Text> : null}
          </View>
        ) : null}
        {s.kind === 'run' && s.run?.purpose ? <Text className="mb-3 text-[14px] leading-5 text-muted">{s.run.purpose}</Text> : null}
        <Row className="gap-2">
          <Button label={s.kind === 'run' ? 'Start run' : 'Start workout'} icon="play" variant={s.kind === 'run' ? 'run' : 'primary'} className="flex-1" onPress={() => startSession(s)} />
          <Button label="Details" variant="secondary" onPress={() => router.push(`/session/${s.id}`)} />
        </Row>
      </View>
    </View>
  );
}
