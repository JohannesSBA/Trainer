import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';

import { formatDayLabel, parseISODate, today, WEEKDAY_SHORT, weekday } from '@/domain/dates';
import { exerciseName } from '@/domain/exercises';
import type { ScheduledSession, Units } from '@/domain/types';
import { formatDistance, paceRange } from '@/domain/units';

import { tap, type IconName } from './primitives';
import { C, kindColor } from './theme';

export const kindIcon = (s: Pick<ScheduledSession, 'kind'>): IconName =>
  s.kind === 'strength' ? 'barbell' : s.kind === 'run' ? 'walk' : s.kind === 'mobility' ? 'body' : 'moon';

export const STATUS_META: Record<ScheduledSession['status'], { label: string; color: string; icon: IconName }> = {
  planned: { label: 'Planned', color: C.muted, icon: 'ellipse-outline' },
  completed: { label: 'Done', color: C.ok, icon: 'checkmark-circle' },
  partial: { label: 'Partial', color: C.warn, icon: 'contrast' },
  skipped: { label: 'Skipped', color: C.faint, icon: 'close-circle' },
};

export function sessionSubtitle(s: ScheduledSession, units: Units): string {
  if (s.kind === 'run' && s.run) {
    const parts = [s.run.distanceKm ? formatDistance(s.run.distanceKm, units, 1) : s.run.durationMin ? `${s.run.durationMin} min` : undefined, paceRange(s.run.paceMinSecPerKm, s.run.paceMaxSecPerKm, units)];
    return parts.filter(Boolean).join(' · ');
  }
  if (s.kind === 'strength' && s.strength) {
    const n = s.strength.exercises.length;
    const first = s.strength.exercises.slice(0, 2).map((e) => exerciseName(e.exerciseId)).join(', ');
    return `${n} exercises${s.estMinutes ? ` · ~${s.estMinutes} min` : ''}${first ? ` · ${first}` : ''}`;
  }
  if (s.kind === 'rest') return 'Recover, walk, sleep well';
  return s.notes ?? '';
}

export function SessionRow({ s, units, onPress, showDate, onLongPress, dimmed }: { s: ScheduledSession; units: Units; onPress?: () => void; showDate?: boolean; onLongPress?: () => void; dimmed?: boolean }) {
  const color = kindColor(s.kind);
  const st = STATUS_META[s.status];
  const done = s.status === 'completed' || s.status === 'skipped';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${s.title}, ${st.label}${showDate ? `, ${formatDayLabel(s.date)}` : ''}`}
      onPress={() => { tap(); onPress?.(); }}
      onLongPress={onLongPress}
      delayLongPress={300}
      className={`mb-2.5 flex-row items-center gap-3 rounded-2xl border border-line bg-card p-3.5 active:opacity-80 ${dimmed ? 'opacity-50' : ''}`}
    >
      <View style={{ backgroundColor: `${color}1F` }} className="h-11 w-11 items-center justify-center rounded-xl">
        <Ionicons name={kindIcon(s)} size={21} color={color} />
      </View>
      <View className="flex-1">
        <Text className={`text-[16px] font-semibold ${s.status === 'skipped' ? 'text-muted line-through' : 'text-ink'}`} numberOfLines={1}>{s.title}</Text>
        <Text className="mt-0.5 text-[13px] text-muted" numberOfLines={1}>{showDate ? `${formatDayLabel(s.date)} · ` : ''}{sessionSubtitle(s, units)}</Text>
      </View>
      {s.kind !== 'rest' ? <Ionicons name={st.icon} size={22} color={done || s.status === 'partial' ? st.color : C.faint} /> : null}
    </Pressable>
  );
}

/** Seven-day strip with activity dots. */
export function WeekStrip({ dates, sessions, selected, onSelect }: { dates: string[]; sessions: ScheduledSession[]; selected: string; onSelect: (d: string) => void }) {
  const t = today();
  return (
    <View className="flex-row justify-between">
      {dates.map((d) => {
        const day = sessions.filter((s) => s.date === d && s.kind !== 'rest');
        const isSel = d === selected;
        const allDone = day.length > 0 && day.every((s) => s.status === 'completed' || s.status === 'partial');
        return (
          <Pressable key={d} accessibilityRole="button" accessibilityLabel={formatDayLabel(d)} accessibilityState={{ selected: isSel }} onPress={() => { tap(); onSelect(d); }} className={`w-[13.5%] items-center rounded-2xl py-2.5 ${isSel ? 'bg-ink' : d === t ? 'bg-elevated' : ''}`}>
            <Text className={`text-[11px] font-semibold ${isSel ? 'text-bg' : 'text-muted'}`}>{WEEKDAY_SHORT[weekday(d)].slice(0, 1)}</Text>
            <Text className={`mt-1 text-[17px] font-bold ${isSel ? 'text-bg' : 'text-ink'}`}>{parseISODate(d).getDate()}</Text>
            <View className="mt-1.5 h-1.5 flex-row gap-0.5">
              {allDone ? (
                <Ionicons name="checkmark" size={10} color={isSel ? C.bg : C.ok} />
              ) : (
                day.slice(0, 3).map((s) => <View key={s.id} style={{ backgroundColor: s.status === 'skipped' ? C.faint : kindColor(s.kind) }} className="h-1.5 w-1.5 rounded-full" />)
              )}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
