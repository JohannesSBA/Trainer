import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import Animated, { SlideInDown, SlideOutDown } from 'react-native-reanimated';

import { formatDuration } from '@/domain/units';
import { C } from '@/ui/theme';

/** Wall-clock based so it stays correct if the app is backgrounded. */
export function useRestTimer() {
  const [endsAt, setEndsAt] = useState<number | undefined>();
  const [total, setTotal] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(false);
  useEffect(() => {
    if (!endsAt) return;
    fired.current = false;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [endsAt]);
  const remaining = endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : 0;
  useEffect(() => {
    if (endsAt && remaining === 0 && !fired.current) {
      fired.current = true;
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const t = setTimeout(() => setEndsAt(undefined), 1500);
      return () => clearTimeout(t);
    }
  }, [remaining, endsAt]);
  return {
    remaining,
    total,
    active: !!endsAt,
    start: (sec: number) => {
      setTotal(sec);
      setNow(Date.now());
      setEndsAt(Date.now() + sec * 1000);
    },
    add: (sec: number) => {
      setEndsAt((e) => (e ? e + sec * 1000 : e));
      setTotal((t) => t + sec);
    },
    stop: () => setEndsAt(undefined),
  };
}

export function RestBar({ timer, bottom }: { timer: ReturnType<typeof useRestTimer>; bottom: number }) {
  if (!timer.active) return null;
  const pct = timer.total ? 1 - timer.remaining / timer.total : 1;
  return (
    <Animated.View entering={SlideInDown.duration(220)} exiting={SlideOutDown.duration(180)} style={{ position: 'absolute', left: 16, right: 16, bottom }}>
      <View className="overflow-hidden rounded-3xl border border-line bg-elevated">
        <View style={{ width: `${pct * 100}%`, backgroundColor: `${C.accent}26` }} className="absolute bottom-0 left-0 top-0" />
        <View className="flex-row items-center px-4 py-3">
          <Ionicons name="timer-outline" size={22} color={C.accent} />
          <View className="ml-3 flex-1">
            <Text className="text-[12px] uppercase tracking-wider text-muted">{timer.remaining === 0 ? 'Rest done' : 'Rest'}</Text>
            <Text style={{ fontVariant: ['tabular-nums'] }} className="text-[24px] font-bold text-ink" accessibilityLiveRegion="polite">{formatDuration(timer.remaining)}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Subtract 15 seconds" onPress={() => timer.add(-15)} className="mr-2 h-11 items-center justify-center rounded-xl bg-card px-3"><Text className="font-semibold text-ink">−15</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Add 15 seconds" onPress={() => timer.add(15)} className="mr-2 h-11 items-center justify-center rounded-xl bg-card px-3"><Text className="font-semibold text-ink">+15</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Skip rest" onPress={timer.stop} className="h-11 items-center justify-center rounded-xl bg-accent px-4"><Text className="font-semibold text-bg">Skip</Text></Pressable>
        </View>
      </View>
    </Animated.View>
  );
}
