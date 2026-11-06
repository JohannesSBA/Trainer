import '../global.css';
import '@/lib/polyfills';
import '@/features/run-tracker'; // registers the background location task at startup

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, Stack, ThemeProvider, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { rescheduleReminders } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { useStore } from '@/state/store';
import { syncNow } from '@/sync/sync';
import { C } from '@/ui/theme';

void SplashScreen.preventAutoHideAsync().catch(() => {});

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 60_000 } } });

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: C.bg, card: C.bg, border: C.line, primary: C.accent, text: C.ink },
};

function useHydration() {
  return useSyncExternalStore(
    (cb) => useStore.persist.onFinishHydration(cb),
    () => useStore.persist.hasHydrated(),
    () => false,
  );
}

function useOnboardingGate(ready: boolean) {
  const onboarded = useStore((s) => s.onboarded);
  const segments = useSegments();
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    const inOnboarding = segments[0] === 'onboarding' || segments[0] === 'auth';
    if (!onboarded && !inOnboarding) router.replace('/onboarding');
    else if (onboarded && segments[0] === 'onboarding') router.replace('/');
  }, [ready, onboarded, segments, router]);
}

function useBackgroundSync(ready: boolean) {
  const outboxLen = useStore((s) => s.outbox.length);
  useEffect(() => {
    if (!ready || !supabase) return;
    void syncNow();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && void syncNow());
    const { data } = supabase.auth.onAuthStateChange((evt) => evt === 'SIGNED_IN' && void syncNow());
    return () => {
      sub.remove();
      data.subscription.unsubscribe();
    };
  }, [ready]);
  useEffect(() => {
    if (!ready || !supabase || !outboxLen) return;
    const t = setTimeout(() => void syncNow(), 4000); // debounce bursts of edits
    return () => clearTimeout(t);
  }, [ready, outboxLen]);
}

function useReminders(ready: boolean) {
  const prefs = useStore((s) => s.notifications);
  const sessions = useStore((s) => s.sessions);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => void rescheduleReminders(prefs, sessions).catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [ready, prefs, sessions]);
}

export default function RootLayout() {
  const hydrated = useHydration();
  useReminders(hydrated);
  useOnboardingGate(hydrated);
  useBackgroundSync(hydrated);
  useEffect(() => {
    if (hydrated) void SplashScreen.hideAsync().catch(() => {});
  }, [hydrated]);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.bg }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider value={theme}>
            <StatusBar style="light" />
            {hydrated ? (
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: 'default' }}>
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="onboarding" options={{ gestureEnabled: false, animation: 'fade' }} />
                <Stack.Screen name="workout/[id]" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
                <Stack.Screen name="run/live" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
                <Stack.Screen name="run/manual" options={{ presentation: 'modal' }} />
                <Stack.Screen name="checkin" options={{ presentation: 'modal' }} />
                <Stack.Screen name="exercises" options={{ presentation: 'modal' }} />
                <Stack.Screen name="session/new" options={{ presentation: 'modal' }} />
              </Stack>
            ) : null}
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
