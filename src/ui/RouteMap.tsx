// Route preview drawn as SVG (Android, web). Needs no map API key.
// iOS uses Apple Maps via RouteMap.ios.tsx.
import { useState } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import type { RoutePoint } from '@/domain/types';

import { C } from './theme';

export function RouteMap({ points, height = 220, live: _live }: { points: RoutePoint[]; height?: number; live?: boolean }) {
  const [w, setW] = useState(320);
  if (points.length < 2) {
    return (
      <View style={{ height }} className="items-center justify-center rounded-3xl bg-elevated">
        <Text className="text-[13px] text-muted">Waiting for GPS…</Text>
      </View>
    );
  }
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const k = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180));
  const spanX = (maxLng - minLng) * k || 1e-5;
  const spanY = maxLat - minLat || 1e-5;
  const pad = 18;
  const scale = Math.min((w - pad * 2) / spanX, (height - pad * 2) / spanY);
  const ox = (w - spanX * scale) / 2;
  const oy = (height - spanY * scale) / 2;
  const xy = points.map((p) => ({ x: ox + (p.lng - minLng) * k * scale, y: oy + (maxLat - p.lat) * scale }));
  const d = xy.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height }} className="overflow-hidden rounded-3xl bg-elevated" accessibilityLabel="Route map">
      <Svg width={w} height={height}>
        <Path d={d} stroke={C.run} strokeWidth={4} fill="none" strokeLinejoin="round" strokeLinecap="round" />
        <Circle cx={xy[0].x} cy={xy[0].y} r={6} fill={C.ok} stroke={C.bg} strokeWidth={2} />
        <Circle cx={xy[xy.length - 1].x} cy={xy[xy.length - 1].y} r={6} fill={C.run} stroke={C.bg} strokeWidth={2} />
      </Svg>
    </View>
  );
}
