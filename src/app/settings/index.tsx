import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, Switch, Text, View } from 'react-native';

import { shareExport } from '@/lib/export';
import { requestNotificationPermission } from '@/lib/notifications';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { useStore } from '@/state/store';
import { syncNow } from '@/sync/sync';
import { Banner, Button, Card, Chip, IconButton, Row, Screen, Section, Segmented, Title, type IconName } from '@/ui/primitives';
import { C } from '@/ui/theme';

function useSession() {
  return useQuery({
    queryKey: ['auth-session'],
    enabled: !!supabase,
    queryFn: async () => (await supabase!.auth.getSession()).data.session,
  });
}

const confirm = (title: string, msg: string, ok: string, onOk: () => void) => {
  if (Platform.OS === 'web') return onOk();
  Alert.alert(title, msg, [{ text: 'Cancel', style: 'cancel' }, { text: ok, style: 'destructive', onPress: onOk }]);
};

function ToggleRow({ label, sub, value, onChange }: { label: string; sub?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row className="justify-between border-t border-line py-3 first:border-t-0">
      <View className="flex-1 pr-3">
        <Text className="text-[15px] text-ink">{label}</Text>
        {sub ? <Text className="mt-0.5 text-[12px] text-muted">{sub}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: C.accent, false: C.elevated }} thumbColor={C.ink} accessibilityLabel={label} />
    </Row>
  );
}

function LinkRow({ icon, label, sub, onPress, color = C.ink }: { icon: IconName; label: string; sub?: string; onPress: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" className="flex-row items-center gap-3 py-3 active:opacity-70">
      <Ionicons name={icon} size={20} color={color} />
      <View className="flex-1">
        <Text style={{ color }} className="text-[15px]">{label}</Text>
        {sub ? <Text className="text-[12px] text-muted">{sub}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={16} color={C.faint} />
    </Pressable>
  );
}

export default function Settings() {
  const qc = useQueryClient();
  const s = useStore();
  const session = useSession();
  const user = session.data?.user;
  const [syncMsg, setSyncMsg] = useState<string | undefined>();
  const [busy, setBusy] = useState<string | undefined>();

  const doSync = async () => {
    setBusy('sync');
    const r = await syncNow();
    setBusy(undefined);
    setSyncMsg(r.ok ? `Synced · ${r.pushed} sent, ${r.pulled} received` : r.error);
  };

  const signOut = async () => {
    await supabase?.auth.signOut();
    await qc.invalidateQueries({ queryKey: ['auth-session'] });
  };

  const deleteAccount = () =>
    confirm('Delete account and all data?', 'This permanently removes your training history from the cloud and this device. This cannot be undone.', 'Delete everything', async () => {
      setBusy('delete');
      try {
        if (user && supabase) {
          const { error } = await supabase.rpc('delete_my_account');
          if (error) throw error;
          await supabase.auth.signOut();
        }
        useStore.getState().resetAll();
        await qc.clear();
        router.replace('/onboarding');
      } catch (e) {
        setSyncMsg(`Delete failed: ${e instanceof Error ? e.message : e}`);
      } finally {
        setBusy(undefined);
      }
    });

  const resetLocal = () =>
    confirm(s.demo ? 'Exit demo?' : 'Erase local data?', s.demo ? 'Demo data will be removed and you’ll set up your own plan.' : 'Removes all data on this device. Cloud data (if signed in) is kept.', s.demo ? 'Exit demo' : 'Erase', () => {
      useStore.getState().resetAll();
      router.replace('/onboarding');
    });

  return (
    <Screen>
      <Row className="mt-2"><IconButton icon="chevron-back" label="Back" onPress={() => router.back()} /></Row>
      <Title>Settings</Title>
      {s.demo ? <Banner tone="info" text="You’re exploring demo data. Exit demo below to set up your own plan." /> : null}

      <Section title="Account & sync">
        <Card>
          {!supabaseConfigured ? (
            <Text className="text-[14px] leading-5 text-muted">Local-only mode. Configure Supabase (see README) to back up and sync your data.</Text>
          ) : user ? (
            <>
              <Text className="text-[15px] text-ink">{user.email}</Text>
              <Text className="mt-1 text-[12px] text-muted">{s.outbox.length ? `${s.outbox.length} change(s) waiting to sync` : 'All changes synced'}{s.lastSyncedAt ? ` · last sync ${new Date(s.lastSyncedAt).toLocaleTimeString()}` : ''}</Text>
              {syncMsg ? <Text className="mt-1 text-[12px] text-recover">{syncMsg}</Text> : null}
              <Row className="mt-3 gap-2">
                <Button label="Sync now" size="sm" variant="secondary" loading={busy === 'sync'} onPress={doSync} />
                <Button label="Sign out" size="sm" variant="ghost" onPress={signOut} />
              </Row>
            </>
          ) : (
            <>
              <Text className="mb-3 text-[14px] text-muted">Sign in to back up your training and sync it across devices.</Text>
              <Button label="Sign in or create account" size="sm" onPress={() => router.push('/auth')} />
            </>
          )}
        </Card>
      </Section>

      <Section title="Training">
        <Card>
          <LinkRow icon="person-outline" label="Training profile" sub="Goals, schedule, equipment, running, limitations" onPress={() => router.push('/settings/profile')} />
          <View className="border-t border-line pt-3">
            <Text className="mb-2 text-[13px] text-muted">Units</Text>
            <Segmented options={[{ value: 'imperial', label: 'mi · lb' }, { value: 'metric', label: 'km · kg' }]} value={s.profile?.units ?? 'metric'} onChange={(units) => s.updateProfile({ units })} />
          </View>
        </Card>
      </Section>

      <Section title="Reminders">
        <Card>
          <ToggleRow
            label="Enable reminders"
            value={s.notifications.enabled}
            onChange={async (v) => {
              if (v && !(await requestNotificationPermission())) return setSyncMsg('Notifications are blocked in system settings.');
              s.setNotifications({ enabled: v });
            }}
          />
          {s.notifications.enabled ? (
            <>
              <ToggleRow label="Today’s workout" sub={`Each training day at ${s.notifications.dailyTime}`} value={s.notifications.dailyWorkout} onChange={(v) => s.setNotifications({ dailyWorkout: v })} />
              {s.notifications.dailyWorkout ? (
                <View className="flex-row flex-wrap pb-2">
                  {['06:00', '07:30', '12:00', '17:00'].map((t) => <Chip key={t} label={t} selected={s.notifications.dailyTime === t} onPress={() => s.setNotifications({ dailyTime: t })} />)}
                </View>
              ) : null}
              <ToggleRow label="Key runs" sub="Evening before long and quality runs" value={s.notifications.runReminder} onChange={(v) => s.setNotifications({ runReminder: v })} />
              <ToggleRow label="Unfinished session" sub="One gentle note in the evening — off by default" value={s.notifications.missedNudge} onChange={(v) => s.setNotifications({ missedNudge: v })} />
              <ToggleRow label="Weekly review" sub="Monday morning" value={s.notifications.weeklyReview} onChange={(v) => s.setNotifications({ weeklyReview: v })} />
              <ToggleRow label="Plan updates" sub="Sunday, when next week is planned" value={s.notifications.planChanges} onChange={(v) => s.setNotifications({ planChanges: v })} />
            </>
          ) : null}
          {Platform.OS === 'web' ? <Text className="mt-2 text-[12px] text-faint">Reminders are available on iOS and Android.</Text> : null}
        </Card>
      </Section>

      <Section title="Health integrations">
        <Card>
          {[['Apple Health', 'logo-apple'], ['Health Connect', 'logo-android'], ['Strava', 'bicycle-outline'], ['Garmin', 'watch-outline']].map(([n, i]) => (
            <Row key={n} className="gap-3 py-2.5">
              <Ionicons name={i as IconName} size={18} color={C.muted} />
              <Text className="flex-1 text-[15px] text-ink">{n}</Text>
              <Text className="text-[12px] text-faint">Coming later</Text>
            </Row>
          ))}
          <Text className="mt-1 text-[12px] text-faint">Imports will require explicit permission, skip duplicates, and can be disconnected and removed at any time.</Text>
        </Card>
      </Section>

      <Section title="Your data">
        <Card>
          <LinkRow icon="download-outline" label="Export history" sub="JSON + CSV of workouts and runs" onPress={async () => { setBusy('export'); try { setSyncMsg(await shareExport()); } catch (e) { setSyncMsg(String(e)); } setBusy(undefined); }} />
          <LinkRow icon="refresh-outline" label={s.demo ? 'Exit demo' : 'Erase data on this device'} onPress={resetLocal} />
          <LinkRow icon="trash-outline" label="Delete account and all data" color={C.danger} onPress={deleteAccount} />
          {syncMsg ? <Text className="mt-1 text-[12px] text-muted">{syncMsg}</Text> : null}
        </Card>
      </Section>

      <Text className="text-center text-[12px] leading-5 text-faint">
        Trainer {Constants.expoConfig?.version ?? ''} · Training suggestions are not medical advice.{'\n'}Stop and seek professional care for pain, dizziness or chest symptoms.
      </Text>
    </Screen>
  );
}
