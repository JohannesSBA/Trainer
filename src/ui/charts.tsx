// Lightweight SVG charts. Tap a bar/point to inspect its value.
import { useState } from 'react';
import { Pressable, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { C } from './theme';

export interface Datum {
  label: string;
  value: number;
  secondary?: number; // e.g. planned vs completed
}

function useWidth(initial = 320) {
  const [w, setW] = useState(initial);
  return { w, onLayout: (e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width) };
}

export function BarChart({ data, color = C.accent, height = 150, format = (v: number) => String(Math.round(v)), secondaryColor = C.line }: { data: Datum[]; color?: string; height?: number; format?: (v: number) => string; secondaryColor?: string }) {
  const { w, onLayout } = useWidth();
  const [sel, setSel] = useState<number | undefined>(data.length - 1);
  const max = Math.max(1, ...data.map((d) => Math.max(d.value, d.secondary ?? 0)));
  const gap = 6;
  const bw = Math.max(4, (w - gap * (data.length - 1)) / Math.max(1, data.length));
  const chartH = height - 22;
  const s = sel !== undefined ? data[sel] : undefined;
  return (
    <View onLayout={onLayout} accessible accessibilityLabel={`Bar chart. ${data.map((d) => `${d.label}: ${format(d.value)}`).join(', ')}`}>
      <View className="mb-2 h-6 flex-row items-baseline gap-2">
        {s ? (
          <>
            <Text style={{ color, fontVariant: ['tabular-nums'] }} className="text-[18px] font-bold">{format(s.value)}</Text>
            {s.secondary !== undefined ? <Text className="text-[13px] text-muted">of {format(s.secondary)} planned</Text> : null}
            <Text className="text-[13px] text-muted">· {s.label}</Text>
          </>
        ) : null}
      </View>
      <Svg width={w} height={chartH}>
        {data.map((d, i) => {
          const x = i * (bw + gap);
          const h2 = d.secondary !== undefined ? (d.secondary / max) * (chartH - 4) : 0;
          return (
            <Rect key={`b${i}`} x={x} y={chartH - Math.max(h2, 0)} width={bw} height={Math.max(h2, 0)} rx={Math.min(6, bw / 2)} fill={secondaryColor} opacity={0.6} />
          );
        })}
        {data.map((d, i) => {
          const x = i * (bw + gap);
          const h = Math.max(d.value > 0 ? 3 : 0, (d.value / max) * (chartH - 4));
          return <Rect key={i} x={x} y={chartH - h} width={bw} height={h} rx={Math.min(6, bw / 2)} fill={color} opacity={sel === undefined || sel === i ? 1 : 0.45} />;
        })}
      </Svg>
      <View className="absolute bottom-[22px] left-0 right-0 top-8 flex-row" style={{ gap }}>
        {data.map((d, i) => (
          <Pressable key={i} accessibilityLabel={`${d.label} ${format(d.value)}`} onPress={() => setSel(i)} style={{ width: bw }} className="h-full" />
        ))}
      </View>
      <View className="mt-1.5 flex-row" style={{ gap }}>
        {data.map((d, i) => (
          <Text key={i} style={{ width: bw }} numberOfLines={1} className={`text-center text-[10px] ${sel === i ? 'text-ink' : 'text-faint'}`}>{data.length > 8 && i % 2 ? '' : d.label}</Text>
        ))}
      </View>
    </View>
  );
}

export function LineChart({ data, color = C.accent, height = 150, format = (v: number) => String(Math.round(v)), invert = false }: { data: Datum[]; color?: string; height?: number; format?: (v: number) => string; invert?: boolean }) {
  const { w, onLayout } = useWidth();
  const [sel, setSel] = useState<number | undefined>(data.length - 1);
  const pts = data.filter((d) => d.value > 0);
  if (pts.length < 2) {
    return (
      <View onLayout={onLayout} style={{ height }} className="items-center justify-center">
        <Text className="text-[13px] text-faint">Not enough data yet</Text>
      </View>
    );
  }
  const vals = pts.map((d) => d.value);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const pad = (hi - lo) * 0.15 || hi * 0.1 || 1;
  const min = lo - pad;
  const max = hi + pad;
  const chartH = height - 28;
  const xy = pts.map((d, i) => {
    const x = (i / (pts.length - 1)) * (w - 12) + 6;
    const t = (d.value - min) / (max - min);
    return { x, y: 6 + (invert ? t : 1 - t) * (chartH - 12), d };
  });
  const path = xy.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = `${path} L${xy[xy.length - 1].x},${chartH} L${xy[0].x},${chartH} Z`;
  const s = sel !== undefined ? xy[Math.min(sel, xy.length - 1)] : undefined;
  return (
    <View onLayout={onLayout} accessible accessibilityLabel={`Line chart. ${pts.map((d) => `${d.label}: ${format(d.value)}`).join(', ')}`}>
      <View className="mb-2 h-6 flex-row items-baseline gap-2">
        {s ? (
          <>
            <Text style={{ color, fontVariant: ['tabular-nums'] }} className="text-[18px] font-bold">{format(s.d.value)}</Text>
            <Text className="text-[13px] text-muted">· {s.d.label}</Text>
          </>
        ) : null}
      </View>
      <Svg width={w} height={chartH}>
        <Defs>
          <LinearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={0.28} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path d={area} fill="url(#fill)" />
        <Path d={path} stroke={color} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
        {s ? <Line x1={s.x} x2={s.x} y1={0} y2={chartH} stroke={C.line} strokeWidth={1} /> : null}
        {s ? <Circle cx={s.x} cy={s.y} r={5} fill={C.bg} stroke={color} strokeWidth={2.5} /> : null}
      </Svg>
      <View className="absolute left-0 right-0 top-8 flex-row" style={{ height: chartH }}>
        {xy.map((p, i) => (
          <Pressable key={i} accessibilityLabel={`${p.d.label} ${format(p.d.value)}`} onPress={() => setSel(i)} className="h-full flex-1" />
        ))}
      </View>
      <View className="mt-1.5 flex-row justify-between">
        <Text className="text-[10px] text-faint">{pts[0].label}</Text>
        <Text className="text-[10px] text-faint">{pts[pts.length - 1].label}</Text>
      </View>
    </View>
  );
}

export function Ring({ progress, size = 72, stroke = 8, color = C.accent, children }: { progress: number; size?: number; stroke?: number; color?: string; children?: React.ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress));
  return (
    <View style={{ width: size, height: size }} className="items-center justify-center">
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={C.elevated} strokeWidth={stroke} fill="none" />
        {p > 0 ? <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeDasharray={`${c * p} ${c}`} strokeLinecap="round" /> : null}
      </Svg>
      {children}
    </View>
  );
}

export function HBars({ data, color = C.accent, format = (v: number) => String(Math.round(v)) }: { data: Datum[]; color?: string; format?: (v: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <View className="gap-2.5">
      {data.map((d) => (
        <View key={d.label} className="flex-row items-center gap-3">
          <Text className="w-24 text-[13px] text-muted">{d.label}</Text>
          <View className="h-2.5 flex-1 overflow-hidden rounded-full bg-elevated">
            <View style={{ width: `${(d.value / max) * 100}%`, backgroundColor: color }} className="h-full rounded-full" />
          </View>
          <Text style={{ fontVariant: ['tabular-nums'] }} className="w-10 text-right text-[13px] font-semibold text-ink">{format(d.value)}</Text>
        </View>
      ))}
    </View>
  );
}
