import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text } from 'react-native';

import { supabase, supabaseConfigured } from '@/lib/supabase';
import { useStore } from '@/state/store';
import { enqueueAllLocal, syncNow } from '@/sync/sync';
import { Banner, Button, Field, IconButton, Row, Screen, Segmented, Title } from '@/ui/primitives';
import { C } from '@/ui/theme';

export default function Auth() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'info' | 'danger' | 'ok'; text: string } | undefined>();

  if (!supabaseConfigured || !supabase) {
    return (
      <Screen>
        <Row className="mt-2 justify-end"><IconButton icon="close" label="Close" onPress={() => router.back()} /></Row>
        <Title>Cloud sync</Title>
        <Banner text="Supabase isn’t configured for this build. Add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env (see README). Everything works locally in the meantime." />
      </Screen>
    );
  }

  const submit = async () => {
    setBusy(true);
    setMsg(undefined);
    try {
      const fn = mode === 'signin' ? supabase!.auth.signInWithPassword({ email: email.trim(), password }) : supabase!.auth.signUp({ email: email.trim(), password, options: { data: { name: useStore.getState().profile?.name } } });
      const { data, error } = await fn;
      if (error) throw error;
      if (!data.session) {
        setMsg({ tone: 'ok', text: 'Check your email to confirm your account, then sign in.' });
        return;
      }
      // Upload anything recorded before signing in (skip demo data).
      if (!useStore.getState().demo) enqueueAllLocal();
      const r = await syncNow();
      if (!r.ok) setMsg({ tone: 'danger', text: `Signed in, but sync failed: ${r.error}` });
      else router.back();
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : 'Sign-in failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <Screen edges={['top', 'bottom']}>
        <Row className="mt-2 justify-end"><IconButton icon="close" label="Close" onPress={() => router.back()} /></Row>
        <Title sub="Back up and sync across devices">Your account</Title>
        <Segmented options={[{ value: 'signin', label: 'Sign in' }, { value: 'signup', label: 'Create account' }]} value={mode} onChange={setMode} />
        <Text className="mb-4 mt-3 text-[14px] text-muted">Your training data stays on this device and syncs to your private Supabase database when signed in.</Text>
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} textContentType={mode === 'signin' ? 'password' : 'newPassword'} hint={mode === 'signup' ? 'At least 8 characters.' : undefined} />
        {msg ? <Banner tone={msg.tone} text={msg.text} /> : null}
        <Button label={mode === 'signin' ? 'Sign in' : 'Create account'} size="lg" loading={busy} disabled={!email.includes('@') || password.length < (mode === 'signup' ? 8 : 1)} onPress={submit} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
