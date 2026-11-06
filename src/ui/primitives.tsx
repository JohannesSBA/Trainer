import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { C } from './theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export const tap = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
  if (Platform.OS !== 'web') void Haptics.impactAsync(style);
};
export const success = () => {
  if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
};

export function Screen({ children, scroll = true, edges = ['top'], padded = true }: { children: ReactNode; scroll?: boolean; edges?: ('top' | 'bottom')[]; padded?: boolean }) {
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: C.bg }}>
      {scroll ? (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingHorizontal: padded ? 20 : 0, paddingBottom: 120 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {children}
        </ScrollView>
      ) : (
        <View className={`flex-1 ${padded ? 'px-5' : ''}`}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Title({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <View className="mb-5 mt-2">
      {sub ? <Text className="mb-1 text-[13px] font-semibold uppercase tracking-widest text-muted">{sub}</Text> : null}
      <Text className="text-[32px] font-bold tracking-tight text-ink">{children}</Text>
    </View>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View className="mb-6">
      <View className="mb-3 flex-row items-center justify-between">
        <Text className="text-[13px] font-semibold uppercase tracking-widest text-muted">{title}</Text>
        {action}
      </View>
      {children}
    </View>
  );
}

export function Card({ children, className = '', onPress, accessibilityLabel }: { children: ReactNode; className?: string; onPress?: () => void; accessibilityLabel?: string }) {
  const base = `rounded-3xl border border-line bg-card p-4 ${className}`;
  if (!onPress) return <View className={base}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={() => { tap(); onPress(); }} className={`${base} active:opacity-80`}>
      {children}
    </Pressable>
  );
}

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'run';
export function Button({ label, onPress, variant = 'primary', icon, disabled, loading, size = 'md', className = '' }: { label: string; onPress: () => void; variant?: BtnVariant; icon?: IconName; disabled?: boolean; loading?: boolean; size?: 'md' | 'lg' | 'sm'; className?: string }) {
  const bg = { primary: 'bg-accent', run: 'bg-run', secondary: 'bg-elevated border border-line', ghost: 'bg-transparent', danger: 'bg-danger/15 border border-danger/40' }[variant];
  const fg = variant === 'primary' || variant === 'run' ? '#0B0B0D' : variant === 'danger' ? C.danger : C.ink;
  const h = size === 'lg' ? 'h-16' : size === 'sm' ? 'h-10 px-4' : 'h-12 px-5';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled || loading}
      onPress={() => { tap(); onPress(); }}
      className={`flex-row items-center justify-center gap-2 rounded-2xl ${h} ${bg} ${disabled ? 'opacity-40' : 'active:opacity-80'} ${className}`}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={size === 'lg' ? 22 : 18} color={fg} /> : null}
      <Text style={{ color: fg }} className={`font-semibold ${size === 'lg' ? 'text-[18px]' : size === 'sm' ? 'text-[14px]' : 'text-[16px]'}`}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, onPress, label, color = C.ink, size = 22, className = '' }: { icon: IconName; onPress: () => void; label: string; color?: string; size?: number; className?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={10} onPress={() => { tap(); onPress(); }} className={`h-11 w-11 items-center justify-center rounded-full bg-elevated active:opacity-70 ${className}`}>
      <Ionicons name={icon} size={size} color={color} />
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, color = C.accent }: { label: string; selected?: boolean; onPress?: () => void; color?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={() => { tap(); onPress?.(); }}
      style={selected ? { backgroundColor: `${color}22`, borderColor: color } : undefined}
      className="mb-2 mr-2 rounded-full border border-line bg-elevated px-4 py-2.5 active:opacity-80"
    >
      <Text style={{ color: selected ? color : C.ink }} className="text-[15px] font-medium">{label}</Text>
    </Pressable>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View className="flex-row rounded-2xl bg-elevated p-1">
      {options.map((o) => (
        <Pressable key={o.value} accessibilityRole="button" accessibilityState={{ selected: o.value === value }} onPress={() => { tap(); onChange(o.value); }} className={`flex-1 items-center rounded-xl py-2.5 ${o.value === value ? 'bg-card' : ''}`}>
          <Text className={`text-[14px] font-semibold ${o.value === value ? 'text-ink' : 'text-muted'}`}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Stat({ label, value, unit, color = C.ink, small }: { label: string; value: string; unit?: string; color?: string; small?: boolean }) {
  return (
    <View>
      <Text className="text-[12px] font-medium uppercase tracking-wider text-muted">{label}</Text>
      <View className="mt-1 flex-row items-baseline gap-1">
        <Text style={{ color, fontVariant: ['tabular-nums'] }} className={`${small ? 'text-[20px]' : 'text-[28px]'} font-bold`}>{value}</Text>
        {unit ? <Text className="text-[13px] font-medium text-muted">{unit}</Text> : null}
      </View>
    </View>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View className="mb-4">
      <Text className="mb-2 text-[14px] font-medium text-muted">{label}</Text>
      <TextInput placeholderTextColor={C.faint} className="h-14 rounded-2xl border border-line bg-elevated px-4 text-[17px] text-ink" {...props} />
      {hint ? <Text className="mt-1.5 text-[12px] text-faint">{hint}</Text> : null}
    </View>
  );
}

export function Stepper({ value, onChange, step = 1, min = 0, max = 999, format = (v: number) => String(v), label }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; format?: (v: number) => string; label?: string }) {
  const set = (v: number) => onChange(Math.max(min, Math.min(max, Math.round(v * 100) / 100)));
  return (
    <View className="flex-row items-center justify-between rounded-2xl border border-line bg-elevated px-2 py-1.5">
      <IconButton icon="remove" label={`Decrease ${label ?? ''}`} onPress={() => set(value - step)} className="bg-card" />
      <Text style={{ fontVariant: ['tabular-nums'] }} className="text-[20px] font-bold text-ink">{format(value)}</Text>
      <IconButton icon="add" label={`Increase ${label ?? ''}`} onPress={() => set(value + step)} className="bg-card" />
    </View>
  );
}

export function Empty({ icon, title, body, action }: { icon: IconName; title: string; body: string; action?: ReactNode }) {
  return (
    <View className="items-center rounded-3xl border border-dashed border-line px-6 py-10">
      <Ionicons name={icon} size={34} color={C.faint} />
      <Text className="mt-3 text-[17px] font-semibold text-ink">{title}</Text>
      <Text className="mt-1 text-center text-[14px] leading-5 text-muted">{body}</Text>
      {action ? <View className="mt-4">{action}</View> : null}
    </View>
  );
}

export function Banner({ tone = 'info', text, icon }: { tone?: 'info' | 'warn' | 'danger' | 'ok'; text: string; icon?: IconName }) {
  const color = { info: C.recover, warn: C.warn, danger: C.danger, ok: C.ok }[tone];
  return (
    <View style={{ borderColor: `${color}55`, backgroundColor: `${color}12` }} className="mb-2 flex-row items-start gap-2.5 rounded-2xl border px-3.5 py-3">
      <Ionicons name={icon ?? (tone === 'ok' ? 'checkmark-circle' : tone === 'info' ? 'information-circle' : 'warning')} size={18} color={color} style={{ marginTop: 1 }} />
      <Text className="flex-1 text-[14px] leading-5 text-ink">{text}</Text>
    </View>
  );
}

export function Row({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <View className={`flex-row items-center ${className}`}>{children}</View>;
}

export function Divider() {
  return <View className="my-3 h-px bg-line" />;
}
