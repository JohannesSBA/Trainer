import { Pressable, Text, View } from 'react-native';

import { tap } from './primitives';
import { C } from './theme';

/** Single row of equal-width RPE buttons (2–10) that never wraps. */
export function RpePicker({ value, onChange, color = C.accent, values = [2, 3, 4, 5, 6, 7, 8, 9, 10] }: { value?: number; onChange: (v: number) => void; color?: string; values?: number[] }) {
  return (
    <View className="flex-row gap-1.5">
      {values.map((n) => {
        const on = value === n;
        return (
          <Pressable
            key={n}
            onPress={() => { tap(); onChange(n); }}
            accessibilityRole="button"
            accessibilityLabel={`RPE ${n}`}
            accessibilityState={{ selected: on }}
            style={on ? { backgroundColor: color } : undefined}
            className={`h-11 flex-1 items-center justify-center rounded-xl ${on ? '' : 'bg-elevated'}`}
          >
            <Text className={`text-[15px] font-bold ${on ? 'text-bg' : 'text-ink'}`}>{n}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
