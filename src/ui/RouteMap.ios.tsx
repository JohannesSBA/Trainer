// Apple Maps route view (no API key required on iOS).
import { useEffect, useRef } from 'react';
import { Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

import type { RoutePoint } from '@/domain/types';

import { C } from './theme';

export function RouteMap({ points, height = 220, live }: { points: RoutePoint[]; height?: number; live?: boolean }) {
  const ref = useRef<MapView>(null);
  const coords = points.map((p) => ({ latitude: p.lat, longitude: p.lng }));
  const last = coords[coords.length - 1];

  useEffect(() => {
    if (!ref.current || coords.length < 2) return;
    if (live && last) ref.current.animateCamera({ center: last, zoom: 16 }, { duration: 400 });
    else ref.current.fitToCoordinates(coords, { edgePadding: { top: 30, right: 30, bottom: 30, left: 30 }, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coords.length, live]);

  if (!coords.length) {
    return (
      <View style={{ height }} className="items-center justify-center rounded-3xl bg-elevated">
        <Text className="text-[13px] text-muted">Waiting for GPS…</Text>
      </View>
    );
  }
  return (
    <View style={{ height }} className="overflow-hidden rounded-3xl">
      <MapView
        ref={ref}
        style={{ flex: 1 }}
        userInterfaceStyle="dark"
        showsUserLocation={live}
        initialRegion={{ latitude: last.latitude, longitude: last.longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 }}
        pitchEnabled={false}
      >
        <Polyline coordinates={coords} strokeColor={C.run} strokeWidth={5} />
        <Marker coordinate={coords[0]} pinColor={C.ok} />
        {!live && coords.length > 1 ? <Marker coordinate={last} pinColor={C.run} /> : null}
      </MapView>
    </View>
  );
}
