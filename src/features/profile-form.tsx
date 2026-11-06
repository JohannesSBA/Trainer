// Profile form sections shared by onboarding and the Settings → Training profile editor.
import { Text, View } from 'react-native';

import { WEEKDAY_SHORT } from '@/domain/dates';
import { EXERCISES } from '@/domain/exercises';
import type { ActivityLevel, Equipment, Experience, FitnessProfile, Goal, TrainingSplit, Weekday } from '@/domain/types';
import { displayToKg, displayToKm, formatPace, kgToDisplay, kmToDisplay, parseClock, KM_PER_MI } from '@/domain/units';
import { Chip, Field, Segmented, Stepper } from '@/ui/primitives';
import { C } from '@/ui/theme';

export type Draft = FitnessProfile;
type P = { d: Draft; set: (patch: Partial<Draft>) => void };

export const DEFAULT_DRAFT: Draft = {
  name: '',
  experience: 'intermediate',
  activityLevel: 'moderate',
  goals: ['hybrid'],
  trainingDaysPerWeek: 5,
  liftDays: [0, 2, 4],
  runDays: [1, 5],
  sessionMinutes: 60,
  equipment: ['barbell', 'dumbbell', 'bench', 'cable', 'machine', 'pullup_bar'],
  weeklyRunKm: 12,
  raceTimes: [],
  split: 'auto',
  limitations: '',
  avoidExerciseIds: [],
  units: 'imperial',
};

function Label({ children, sub }: { children: string; sub?: string }) {
  return (
    <View className="mb-3 mt-4">
      <Text className="text-[16px] font-semibold text-ink">{children}</Text>
      {sub ? <Text className="mt-0.5 text-[13px] text-muted">{sub}</Text> : null}
    </View>
  );
}

const num = (s: string) => {
  const n = Number(s.replace(',', '.'));
  return s.trim() === '' || !isFinite(n) ? undefined : n;
};

export function AboutSection({ d, set }: P) {
  const imperial = d.units === 'imperial';
  const ft = d.heightCm ? Math.floor(d.heightCm / 2.54 / 12) : undefined;
  const inch = d.heightCm ? Math.round((d.heightCm / 2.54) % 12) : undefined;
  return (
    <View>
      <Field label="First name" value={d.name} onChangeText={(name) => set({ name })} placeholder="What should your coach call you?" autoCapitalize="words" />
      <Label>Units</Label>
      <Segmented options={[{ value: 'imperial', label: 'mi · lb' }, { value: 'metric', label: 'km · kg' }]} value={d.units} onChange={(units) => set({ units })} />
      <View className="mt-5 flex-row gap-3">
        <View className="flex-1"><Field label="Age (optional)" keyboardType="number-pad" value={d.age ? String(d.age) : ''} onChangeText={(v) => set({ age: num(v) })} /></View>
        <View className="flex-1">
          <Field label={`Weight (${imperial ? 'lb' : 'kg'}, optional)`} keyboardType="decimal-pad" value={d.weightKg ? String(Math.round(kgToDisplay(d.weightKg, d.units))) : ''} onChangeText={(v) => set({ weightKg: num(v) ? displayToKg(num(v)!, d.units) : undefined })} />
        </View>
      </View>
      {imperial ? (
        <View className="flex-row gap-3">
          <View className="flex-1"><Field label="Height (ft)" keyboardType="number-pad" value={ft !== undefined ? String(ft) : ''} onChangeText={(v) => set({ heightCm: num(v) !== undefined ? ((num(v)! * 12 + (inch ?? 0)) * 2.54) : undefined })} /></View>
          <View className="flex-1"><Field label="(in)" keyboardType="number-pad" value={inch !== undefined ? String(inch) : ''} onChangeText={(v) => set({ heightCm: ((ft ?? 5) * 12 + (num(v) ?? 0)) * 2.54 })} /></View>
        </View>
      ) : (
        <Field label="Height (cm, optional)" keyboardType="number-pad" value={d.heightCm ? String(Math.round(d.heightCm)) : ''} onChangeText={(v) => set({ heightCm: num(v) })} />
      )}
    </View>
  );
}

const EXPERIENCE: { value: Experience; label: string; sub: string }[] = [
  { value: 'beginner', label: 'Beginner', sub: 'Under a year of consistent training' },
  { value: 'intermediate', label: 'Intermediate', sub: '1–3 years, comfortable with main lifts' },
  { value: 'advanced', label: 'Advanced', sub: '3+ years, structured programming' },
];
const ACTIVITY: { value: ActivityLevel; label: string }[] = [
  { value: 'sedentary', label: 'Mostly seated' },
  { value: 'light', label: 'Lightly active' },
  { value: 'moderate', label: 'Active' },
  { value: 'very_active', label: 'Very active' },
];

export function ExperienceSection({ d, set }: P) {
  return (
    <View>
      <Label>Training experience</Label>
      {EXPERIENCE.map((e) => (
        <Chip key={e.value} label={`${e.label} — ${e.sub}`} selected={d.experience === e.value} onPress={() => set({ experience: e.value })} />
      ))}
      <Label>Current activity level</Label>
      <View className="flex-row flex-wrap">
        {ACTIVITY.map((a) => <Chip key={a.value} label={a.label} selected={d.activityLevel === a.value} onPress={() => set({ activityLevel: a.value })} />)}
      </View>
    </View>
  );
}

const GOALS: { value: Goal; label: string }[] = [
  { value: 'hybrid', label: 'Hybrid (lift + run)' },
  { value: 'muscle', label: 'Build muscle' },
  { value: 'strength', label: 'Get stronger' },
  { value: 'endurance', label: 'Endurance' },
  { value: 'weight_loss', label: 'Lose weight' },
  { value: 'general', label: 'General fitness' },
];

export function GoalsSection({ d, set }: P) {
  const toggle = (g: Goal) => {
    const has = d.goals.includes(g);
    const goals = has ? d.goals.filter((x) => x !== g) : [...d.goals, g];
    set({ goals: goals.length ? goals : [g] });
  };
  return (
    <View>
      <Label sub="Pick one or more. The first one you pick is treated as primary.">Goals</Label>
      <View className="flex-row flex-wrap">
        {GOALS.map((g) => <Chip key={g.value} label={`${d.goals[0] === g.value ? '★ ' : ''}${g.label}`} selected={d.goals.includes(g.value)} onPress={() => toggle(g.value)} />)}
      </View>
    </View>
  );
}

function DayPicker({ value, onChange, color }: { value: Weekday[]; onChange: (v: Weekday[]) => void; color: string }) {
  return (
    <View className="flex-row justify-between">
      {WEEKDAY_SHORT.map((label, i) => {
        const on = value.includes(i as Weekday);
        return (
          <View key={label} className="w-[13.5%]">
            <Chip label={label.slice(0, 2)} selected={on} color={color} onPress={() => onChange(on ? value.filter((x) => x !== i) : ([...value, i].sort() as Weekday[]))} />
          </View>
        );
      })}
    </View>
  );
}

export function ScheduleSection({ d, set }: P) {
  const days = new Set([...d.liftDays, ...d.runDays]).size;
  return (
    <View>
      <Label sub="Same-day lift + run is fine for hybrid training.">Lifting days</Label>
      <DayPicker value={d.liftDays} onChange={(liftDays) => set({ liftDays, trainingDaysPerWeek: new Set([...liftDays, ...d.runDays]).size })} color={C.accent} />
      <Label>Running days</Label>
      <DayPicker value={d.runDays} onChange={(runDays) => set({ runDays, trainingDaysPerWeek: new Set([...d.liftDays, ...runDays]).size })} color={C.run} />
      <Text className="mt-1 text-[13px] text-muted">{days} training day{days === 1 ? '' : 's'} · {7 - days} rest</Text>
      {days === 7 ? <Text className="mt-1 text-[13px] text-warn">Consider keeping at least one full rest day.</Text> : null}
      <Label>Typical session length</Label>
      <Stepper label="minutes" value={d.sessionMinutes} step={5} min={20} max={150} onChange={(sessionMinutes) => set({ sessionMinutes })} format={(v) => `${v} min`} />
    </View>
  );
}

const EQUIPMENT: { value: Equipment; label: string }[] = [
  { value: 'barbell', label: 'Barbell & rack' },
  { value: 'dumbbell', label: 'Dumbbells' },
  { value: 'bench', label: 'Bench' },
  { value: 'cable', label: 'Cable station' },
  { value: 'machine', label: 'Machines' },
  { value: 'pullup_bar', label: 'Pull-up bar' },
  { value: 'kettlebell', label: 'Kettlebells' },
  { value: 'bands', label: 'Bands' },
];

export function EquipmentSection({ d, set }: P) {
  const toggle = (e: Equipment) => set({ equipment: d.equipment.includes(e) ? d.equipment.filter((x) => x !== e) : [...d.equipment, e] });
  return (
    <View>
      <Label sub="Bodyweight exercises are always available.">What do you have access to?</Label>
      <View className="flex-row flex-wrap">
        {EQUIPMENT.map((e) => <Chip key={e.value} label={e.label} selected={d.equipment.includes(e.value)} onPress={() => toggle(e.value)} />)}
      </View>
      <View className="mt-2 flex-row flex-wrap">
        <Chip label="Full gym" onPress={() => set({ equipment: EQUIPMENT.map((x) => x.value) })} color={C.recover} />
        <Chip label="Home: dumbbells only" onPress={() => set({ equipment: ['dumbbell', 'bench'] })} color={C.recover} />
      </View>
    </View>
  );
}

export function RunningSection({ d, set }: P) {
  const u = d.units;
  const five = d.raceTimes.find((r) => r.distanceKm === 5);
  const ten = d.raceTimes.find((r) => r.distanceKm === 10);
  const setRace = (km: number, s: string) => {
    const sec = parseClock(s);
    const rest = d.raceTimes.filter((r) => r.distanceKm !== km);
    set({ raceTimes: sec && sec > 60 ? [...rest, { distanceKm: km, seconds: sec }] : rest });
  };
  const fmt = (sec?: number) => (sec ? `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}` : '');
  return (
    <View>
      <Label sub="Average over the last month. Zero is fine.">{`Weekly running (${u === 'metric' ? 'km' : 'mi'})`}</Label>
      <Stepper label="weekly distance" value={Math.round(kmToDisplay(d.weeklyRunKm, u))} step={1} min={0} max={150} onChange={(v) => set({ weeklyRunKm: displayToKm(v, u) })} format={(v) => `${v} ${u === 'metric' ? 'km' : 'mi'}`} />
      <View className="mt-4" />
      <Field
        label={`Comfortable easy pace (min per ${u === 'metric' ? 'km' : 'mi'})`}
        placeholder={u === 'metric' ? '6:00' : '9:40'}
        defaultValue={d.easyPaceSecPerKm ? formatPace(d.easyPaceSecPerKm, u, false) : ''}
        onEndEditing={(e) => {
          const s = parseClock(e.nativeEvent.text);
          set({ easyPaceSecPerKm: s ? (u === 'metric' ? s : s / KM_PER_MI) : undefined });
        }}
        hint="Optional — a pace you could hold while talking."
      />
      <View className="flex-row gap-3">
        <View className="flex-1"><Field label="Recent 5K (mm:ss)" placeholder="25:00" defaultValue={fmt(five?.seconds)} onEndEditing={(e) => setRace(5, e.nativeEvent.text)} /></View>
        <View className="flex-1"><Field label="Recent 10K" placeholder="52:00" defaultValue={fmt(ten?.seconds)} onEndEditing={(e) => setRace(10, e.nativeEvent.text)} /></View>
      </View>
      <Label sub="Optional. Quality runs will be tuned toward it.">Upcoming race</Label>
      <View className="flex-row flex-wrap">
        {[{ km: 5, n: '5K' }, { km: 10, n: '10K' }, { km: 21.0975, n: 'Half' }, { km: 42.195, n: 'Marathon' }].map((r) => (
          <Chip key={r.n} label={r.n} color={C.run} selected={d.raceGoal?.distanceKm === r.km} onPress={() => set({ raceGoal: d.raceGoal?.distanceKm === r.km ? undefined : { name: r.n, distanceKm: r.km, date: d.raceGoal?.date } })} />
        ))}
      </View>
      {d.raceGoal ? (
        <View className="flex-row gap-3">
          <View className="flex-1"><Field label="Race date" placeholder="2027-03-14" defaultValue={d.raceGoal.date ?? ''} onEndEditing={(e) => set({ raceGoal: { ...d.raceGoal!, date: /^\d{4}-\d{2}-\d{2}$/.test(e.nativeEvent.text) ? e.nativeEvent.text : undefined } })} /></View>
          <View className="flex-1"><Field label="Goal time" placeholder="1:45:00" defaultValue={fmt(d.raceGoal.targetSeconds)} onEndEditing={(e) => set({ raceGoal: { ...d.raceGoal!, targetSeconds: parseClock(e.nativeEvent.text) } })} /></View>
        </View>
      ) : null}
    </View>
  );
}

const SPLITS: { value: TrainingSplit; label: string }[] = [
  { value: 'auto', label: 'Choose for me' },
  { value: 'full_body', label: 'Full body' },
  { value: 'upper_lower', label: 'Upper / Lower' },
  { value: 'ppl', label: 'Push / Pull / Legs' },
];

const AVOID_OPTIONS = EXERCISES.filter((e) => e.compound).slice(0, 40);

export function PreferencesSection({ d, set }: P) {
  return (
    <View>
      <Label>Preferred split</Label>
      <View className="flex-row flex-wrap">
        {SPLITS.map((s) => <Chip key={s.value} label={s.label} selected={d.split === s.value} onPress={() => set({ split: s.value })} />)}
      </View>
      <Label sub="Your coach plans around these. This is not medical advice — see a professional for injuries.">Injuries or limitations</Label>
      <Field label="Notes" placeholder="e.g. left knee irritated by deep squats" value={d.limitations} onChangeText={(limitations) => set({ limitations })} multiline />
      <Label>Exercises to avoid</Label>
      <View className="flex-row flex-wrap">
        {AVOID_OPTIONS.map((e) => {
          const on = d.avoidExerciseIds.includes(e.id);
          return <Chip key={e.id} label={e.name} selected={on} color={C.danger} onPress={() => set({ avoidExerciseIds: on ? d.avoidExerciseIds.filter((x) => x !== e.id) : [...d.avoidExerciseIds, e.id] })} />;
        })}
      </View>
    </View>
  );
}
