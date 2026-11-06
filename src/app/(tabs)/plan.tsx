import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Modal, Platform, Pressable, Text, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { addDays, formatDayLabel, parseISODate, startOfWeek, today, WEEKDAY_LONG, weekday, weekDates, localDate } from '@/domain/dates';
import { weekRunKm } from '@/domain/guardrails';
import { proposeReschedule } from '@/domain/reschedule';
import { formatDistance } from '@/domain/units';
import { reviewProposal } from '@/features/actions';
import { aiAvailability, aiPlanWeek } from '@/lib/ai';
import { useStore } from '@/state/store';
import { SessionRow } from '@/ui/fitness';
import { Banner, Button, Card, Chip, IconButton, Row, Screen, Section, Title, tap } from '@/ui/primitives';
import { C } from '@/ui/theme';

export default function Plan() {
  const router = useRouter();
  const t = today();
  const [weekStart, setWeekStart] = useState(startOfWeek(t));
  const [moving, setMoving] = useState<string | undefined>();
  const [blockOpen, setBlockOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | undefined>();
  const sessions = useStore((s) => s.sessions);
  const runs = useStore((s) => s.runs);
  const workouts = useStore((s) => s.workouts);
  const units = useStore((s) => s.profile?.units ?? 'metric');
  const move = useStore((s) => s.moveSession);
  const regenerate = useStore((s) => s.regenerateWeek);
  const ensure = useStore((s) => s.ensurePlannedThrough);

  const dates = weekDates(weekStart);
  const inWeek = sessions.filter((s) => s.date >= dates[0] && s.date <= dates[6]);
  const plannedKm = weekRunKm(inWeek);
  const doneKm = runs.filter((r) => localDate(r.startedAt) >= dates[0] && localDate(r.startedAt) <= dates[6]).reduce((a, r) => a + r.distanceKm, 0);
  const planned = inWeek.filter((s) => s.kind !== 'rest').length;
  const done = inWeek.filter((s) => s.status === 'completed' || s.status === 'partial').length;
  const doneWorkouts = workouts.filter((w) => w.endedAt && localDate(w.startedAt) >= dates[0] && localDate(w.startedAt) <= dates[6]).length;
  const isPastWeek = dates[6] < t;
  const movingSession = sessions.find((s) => s.id === moving);

  const goWeek = (n: number) => {
    const ws = addDays(weekStart, 7 * n);
    if (ws > startOfWeek(t)) ensure(addDays(ws, 6));
    setWeekStart(ws);
    setMoving(undefined);
  };

  const regen = async (useAi: boolean) => {
    const from = weekStart < t ? t : weekStart;
    if (useAi) {
      setBusy(true);
      try {
        const res = await aiPlanWeek(weekStart);
        if (res?.proposal) reviewProposal(res.proposal, 'ai');
        else setNotice(res?.reply ?? 'The coach did not suggest changes.');
      } catch (e) {
        setNotice(`${e instanceof Error ? e.message : 'AI unavailable'} Used the built-in planner instead.`);
        regenerate(weekStart, from);
      } finally {
        setBusy(false);
      }
      return;
    }
    const r = regenerate(weekStart, from);
    setNotice(r.rationale[0]);
  };

  const askRegen = async () => {
    const ai = await aiAvailability();
    const run = (v: boolean) => void regen(v);
    if (Platform.OS === 'web') return run(ai.ok);
    Alert.alert('Regenerate this week?', 'Planned sessions from today onward are replaced. Completed and custom sessions are kept.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Built-in planner', onPress: () => run(false) },
      ...(ai.ok ? [{ text: 'AI coach (preview first)', onPress: () => run(true) }] : []),
    ]);
  };

  return (
    <Screen>
      <Title sub={isPastWeek ? 'Past week' : weekStart === startOfWeek(t) ? 'This week' : 'Upcoming'}>Plan</Title>

      <Row className="mb-4 justify-between">
        <IconButton icon="chevron-back" label="Previous week" onPress={() => goWeek(-1)} />
        <Pressable onPress={() => setWeekStart(startOfWeek(t))} accessibilityRole="button">
          <Text className="text-[16px] font-semibold text-ink">
            {parseISODate(dates[0]).toLocaleString('en-US', { month: 'short', day: 'numeric' })} – {parseISODate(dates[6]).toLocaleString('en-US', { month: 'short', day: 'numeric' })}
          </Text>
        </Pressable>
        <IconButton icon="chevron-forward" label="Next week" onPress={() => goWeek(1)} />
      </Row>

      <Card className="mb-5">
        <Row className="justify-between">
          <View>
            <Text className="text-[12px] uppercase tracking-wider text-muted">Sessions</Text>
            <Text className="mt-1 text-[20px] font-bold text-ink">{done}<Text className="text-[15px] text-muted"> / {planned} planned</Text></Text>
          </View>
          <View className="items-end">
            <Text className="text-[12px] uppercase tracking-wider text-muted">Running</Text>
            <Text className="mt-1 text-[20px] font-bold text-run">{formatDistance(doneKm, units, 1).split(' ')[0]}<Text className="text-[15px] text-muted"> / {formatDistance(plannedKm, units, 1)}</Text></Text>
          </View>
        </Row>
        <View className="mt-3 h-2 flex-row overflow-hidden rounded-full bg-elevated">
          <View style={{ width: `${planned ? (done / planned) * 100 : 0}%` }} className="h-full bg-accent" />
        </View>
        {doneWorkouts > done ? <Text className="mt-2 text-[12px] text-faint">+{doneWorkouts - done} unplanned workout(s) logged</Text> : null}
      </Card>

      {notice ? <Banner text={notice} /> : null}
      {movingSession ? (
        <Animated.View entering={FadeIn}>
          <Banner tone="warn" icon="move" text={`Moving “${movingSession.title}”. Tap a day to drop it there, or tap the session again to cancel.`} />
        </Animated.View>
      ) : null}

      {dates.map((d) => {
        const list = inWeek.filter((s) => s.date === d);
        const isToday = d === t;
        const canDrop = !!moving && d >= t && movingSession?.date !== d;
        return (
          <Animated.View key={d} layout={LinearTransition} style={{ marginBottom: 12 }}>
            <Pressable
              disabled={!canDrop}
              onPress={() => {
                if (!moving) return;
                tap();
                move(moving, d);
                setMoving(undefined);
              }}
              className={`mb-2 flex-row items-center justify-between rounded-xl px-1 py-1 ${canDrop ? 'border border-dashed border-accent bg-accent/10 px-3 py-2.5' : ''}`}
              accessibilityRole={canDrop ? 'button' : undefined}
              accessibilityLabel={canDrop ? `Move to ${WEEKDAY_LONG[weekday(d)]}` : undefined}
            >
              <Text className={`text-[14px] font-semibold ${isToday ? 'text-accent' : 'text-muted'}`}>{formatDayLabel(d)}</Text>
              {canDrop ? <Text className="text-[13px] font-semibold text-accent">Move here</Text> : null}
            </Pressable>
            {list.length === 0 ? <Text className="mb-1 ml-1 text-[14px] text-faint">Rest</Text> : null}
            {list.map((s) => (
              <SessionRow
                key={s.id}
                s={s}
                units={units}
                dimmed={!!moving && moving !== s.id}
                onPress={() => (moving ? setMoving(moving === s.id ? undefined : moving) : router.push(`/session/${s.id}`))}
                onLongPress={() => s.status !== 'completed' && s.kind !== 'rest' && setMoving(s.id)}
              />
            ))}
          </Animated.View>
        );
      })}
      <Text className="mb-5 text-center text-[12px] text-faint">Long-press a session to move it to another day.</Text>

      {!isPastWeek ? (
        <Section title="Adjust this week">
          <View className="gap-2.5">
            <Button label="Add a session" icon="add" variant="secondary" onPress={() => router.push({ pathname: '/session/new', params: { weekStart } })} />
            <Button label="I can't train some days…" icon="calendar-clear-outline" variant="secondary" onPress={() => setBlockOpen(true)} />
            <Button label="Regenerate remaining week" icon="refresh" variant="secondary" loading={busy} onPress={askRegen} />
          </View>
        </Section>
      ) : null}

      <UpcomingBlock from={addDays(startOfWeek(t), 7)} onOpen={(ws) => { ensure(addDays(ws, 6)); setWeekStart(ws); }} />

      <BlockDaysModal
        visible={blockOpen}
        dates={dates.filter((d) => d >= t)}
        onClose={() => setBlockOpen(false)}
        onSubmit={(blocked) => {
          setBlockOpen(false);
          const p = proposeReschedule({ sessions, fromDate: t < weekStart ? weekStart : t, blocked, includeMissed: false });
          if (p) reviewProposal(p);
          else setNotice('Nothing planned on those days needs moving.');
        }}
      />
    </Screen>
  );
}

function UpcomingBlock({ from, onOpen }: { from: string; onOpen: (ws: string) => void }) {
  const sessions = useStore((s) => s.sessions);
  const units = useStore((s) => s.profile?.units ?? 'metric');
  const weeks = [0, 1, 2].map((i) => addDays(from, i * 7));
  return (
    <Section title="Upcoming weeks">
      {weeks.map((ws) => {
        const list = sessions.filter((s) => s.date >= ws && s.date <= addDays(ws, 6));
        const deload = list.some((s) => /Deload/.test(s.title));
        return (
          <Card key={ws} className="mb-2.5" onPress={() => onOpen(ws)} accessibilityLabel={`Open week of ${ws}`}>
            <Row className="justify-between">
              <View>
                <Text className="text-[15px] font-semibold text-ink">Week of {parseISODate(ws).toLocaleString('en-US', { month: 'short', day: 'numeric' })}{deload ? '  · Deload' : ''}</Text>
                <Text className="mt-0.5 text-[13px] text-muted">
                  {list.length ? `${list.filter((s) => s.kind === 'strength').length} lifts · ${list.filter((s) => s.kind === 'run').length} runs · ${formatDistance(weekRunKm(list), units, 0)}` : 'Not planned yet — tap to generate'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={C.faint} />
            </Row>
          </Card>
        );
      })}
    </Section>
  );
}

function BlockDaysModal({ visible, dates, onClose, onSubmit }: { visible: boolean; dates: string[]; onClose: () => void; onSubmit: (d: string[]) => void }) {
  const [sel, setSel] = useState<string[]>([]);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable className="flex-1 bg-black/60" onPress={onClose} />
      <View className="rounded-t-3xl border-t border-line bg-surface p-5 pb-10">
        <Text className="text-[20px] font-bold text-ink">Which days are out?</Text>
        <Text className="mb-4 mt-1 text-[14px] text-muted">Sessions on these days will be moved to keep the week balanced — you’ll review the changes before anything is saved.</Text>
        <View className="mb-4 flex-row flex-wrap">
          {dates.map((d) => (
            <Chip key={d} label={formatDayLabel(d)} selected={sel.includes(d)} color={C.warn} onPress={() => setSel(sel.includes(d) ? sel.filter((x) => x !== d) : [...sel, d])} />
          ))}
        </View>
        <Button label="Rearrange my week" disabled={!sel.length} onPress={() => { onSubmit(sel); setSel([]); }} />
      </View>
    </Modal>
  );
}
