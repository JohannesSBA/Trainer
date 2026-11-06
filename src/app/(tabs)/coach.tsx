import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { aiAvailability, askCoach } from '@/lib/ai';
import { useStore, type CoachMessage } from '@/state/store';
import { IconButton, Row, tap } from '@/ui/primitives';
import { C } from '@/ui/theme';

const PROMPTS = [
  'What should I train today?',
  "I'm exhausted from yesterday. Should I run?",
  "I can't train Thursday or Friday this week. Rearrange my workouts.",
  'I only have 30 minutes today.',
  'Plan my workouts for next week.',
  'Why am I not progressing on squats?',
  'Make my running more focused on my 5K time.',
  'Can I replace today’s leg workout with an easy run?',
];

export default function Coach() {
  const messages = useStore((s) => s.messages);
  const addMessage = useStore((s) => s.addMessage);
  const clear = useStore((s) => s.clearConversation);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<{ ai: boolean; reason?: string }>({ ai: false });
  const list = useRef<FlatList<CoachMessage>>(null);

  useEffect(() => {
    void aiAvailability().then((a) => setMode(a.ok ? { ai: true } : { ai: false, reason: a.reason }));
  }, [messages.length]);

  const send = async (raw?: string) => {
    const q = (raw ?? text).trim();
    if (!q || busy) return;
    tap();
    setText('');
    addMessage({ role: 'user', text: q });
    setBusy(true);
    try {
      const res = await askCoach(q);
      const rec = res.response.proposal ? useStore.getState().addRecommendation(res.response.proposal, res.mode === 'ai' ? 'ai' : 'deterministic') : undefined;
      addMessage({ role: 'assistant', text: res.response.reply, recommendationId: rec?.id, safetyConcern: res.response.safetyConcern });
      if (res.notice) setMode({ ai: false, reason: res.notice });
    } catch (e) {
      addMessage({ role: 'assistant', text: `Something went wrong: ${e instanceof Error ? e.message : 'unknown error'}`, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0} className="flex-1">
        <Row className="justify-between px-5 pb-3 pt-2">
          <View>
            <Text className="text-[32px] font-bold tracking-tight text-ink">Coach</Text>
            <Row className="gap-1.5">
              <View style={{ backgroundColor: mode.ai ? C.ok : C.warn }} className="h-2 w-2 rounded-full" />
              <Text className="text-[13px] text-muted" numberOfLines={1}>{mode.ai ? 'AI coach connected' : mode.reason ?? 'Offline coach'}</Text>
            </Row>
          </View>
          {messages.length ? <IconButton icon="trash-outline" label="Clear conversation" onPress={clear} /> : null}
        </Row>

        <FlatList
          ref={list}
          data={messages}
          keyExtractor={(m) => m.id}
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 24, flexGrow: 1 }}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
          ListEmptyComponent={<EmptyCoach onPick={send} />}
          renderItem={({ item }) => <Bubble m={item} />}
          ListFooterComponent={busy ? <Row className="gap-2 px-2 py-3"><ActivityIndicator color={C.accent} /><Text className="text-[14px] text-muted">Thinking…</Text></Row> : undefined}
        />

        <View className="border-t border-line bg-surface px-3 pb-3 pt-2">
          <Row className="items-end gap-2">
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Ask your coach…"
              placeholderTextColor={C.faint}
              multiline
              className="max-h-32 min-h-[48px] flex-1 rounded-2xl border border-line bg-elevated px-4 py-3 text-[16px] text-ink"
              onSubmitEditing={() => void send()}
              accessibilityLabel="Message to coach"
            />
            <Pressable accessibilityRole="button" accessibilityLabel="Send" disabled={!text.trim() || busy} onPress={() => void send()} className={`h-12 w-12 items-center justify-center rounded-2xl ${text.trim() && !busy ? 'bg-accent' : 'bg-elevated'}`}>
              <Ionicons name="arrow-up" size={22} color={text.trim() && !busy ? C.bg : C.faint} />
            </Pressable>
          </Row>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function EmptyCoach({ onPick }: { onPick: (t: string) => void }) {
  return (
    <View className="flex-1 justify-end">
      <View className="mb-6 items-center">
        <View className="mb-3 h-14 w-14 items-center justify-center rounded-2xl bg-accent/15"><Ionicons name="sparkles" size={28} color={C.accent} /></View>
        <Text className="text-[18px] font-semibold text-ink">Your training, in context</Text>
        <Text className="mt-1 max-w-[300px] text-center text-[14px] leading-5 text-muted">The coach sees your plan, recent sessions and check-ins. Any change it suggests is shown for approval first.</Text>
      </View>
      <ScrollView horizontal={false}>
        {PROMPTS.map((p) => (
          <Pressable key={p} onPress={() => onPick(p)} accessibilityRole="button" className="mb-2 rounded-2xl border border-line bg-card px-4 py-3 active:opacity-70">
            <Text className="text-[15px] text-ink">{p}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

function Bubble({ m }: { m: CoachMessage }) {
  const router = useRouter();
  const rec = useStore((s) => (m.recommendationId ? s.recommendations.find((r) => r.id === m.recommendationId) : undefined));
  const mine = m.role === 'user';
  return (
    <Animated.View entering={FadeInUp.duration(200)} style={{ marginBottom: 12, maxWidth: '88%', alignSelf: mine ? 'flex-end' : 'flex-start' }}>
      <View className={`rounded-3xl px-4 py-3 ${mine ? 'rounded-br-md bg-accent' : m.error ? 'rounded-bl-md border border-danger/40 bg-danger/10' : 'rounded-bl-md bg-card'}`}>
        <Text selectable className={`text-[16px] leading-6 ${mine ? 'text-bg' : 'text-ink'}`}>{m.text}</Text>
      </View>
      {m.safetyConcern ? (
        <Row className="mt-1.5 gap-1.5 px-2">
          <Ionicons name="medkit-outline" size={14} color={C.danger} />
          <Text className="text-[12px] text-danger">Coaching guidance only — not medical advice.</Text>
        </Row>
      ) : null}
      {rec ? (
        <Pressable onPress={() => router.push(`/proposal/${rec.id}`)} accessibilityRole="button" className="mt-2 rounded-2xl border border-accent/40 bg-card p-3.5 active:opacity-80">
          <Row className="gap-2">
            <Ionicons name={rec.status === 'approved' ? 'checkmark-circle' : rec.status === 'rejected' ? 'close-circle' : 'git-pull-request-outline'} size={18} color={rec.status === 'pending' ? C.accent : rec.status === 'approved' ? C.ok : C.faint} />
            <Text className="flex-1 text-[15px] font-semibold text-ink" numberOfLines={1}>{rec.proposal.title}</Text>
            <Text className="text-[13px] text-muted">{rec.status === 'pending' ? 'Review' : rec.status}</Text>
            <Ionicons name="chevron-forward" size={16} color={C.faint} />
          </Row>
          <Text className="mt-1 text-[13px] text-muted" numberOfLines={2}>{rec.proposal.changes.length} change{rec.proposal.changes.length === 1 ? '' : 's'} · {rec.proposal.summary}</Text>
          {rec.warnings.some((w) => w.severity !== 'info') ? <Text className="mt-1 text-[12px] text-warn">{rec.warnings.filter((w) => w.severity !== 'info').length} guardrail note(s)</Text> : null}
        </Pressable>
      ) : null}
    </Animated.View>
  );
}
