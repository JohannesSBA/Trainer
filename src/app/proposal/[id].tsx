// Review screen for any plan change proposal (AI or deterministic).
// Nothing is saved until the user approves; individual changes can be unticked.
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import type { PlanChange } from '@/domain/ai-schemas';
import { previewProposal } from '@/domain/changes';
import { formatDayLabel } from '@/domain/dates';
import type { ScheduledSession } from '@/domain/types';
import { guardCtx, useStore } from '@/state/store';
import { SessionRow, sessionSubtitle } from '@/ui/fitness';
import { Banner, Button, IconButton, Row, Screen, Section, success, tap } from '@/ui/primitives';
import { C } from '@/ui/theme';

function describeChange(c: PlanChange, byId: Map<string, ScheduledSession>, units: 'metric' | 'imperial') {
  const cur = 'sessionId' in c ? byId.get(c.sessionId) : undefined;
  const name = cur?.title ?? 'Session';
  switch (c.op) {
    case 'move':
      return { icon: 'swap-horizontal' as const, color: C.recover, title: `Move ${name}`, sub: `${cur ? formatDayLabel(cur.date) : '?'} → ${formatDayLabel(c.toDate)}` };
    case 'skip':
      return { icon: 'close-circle-outline' as const, color: C.faint, title: `Skip ${name}`, sub: cur ? formatDayLabel(cur.date) : '' };
    case 'delete':
      return { icon: 'trash-outline' as const, color: C.danger, title: `Remove ${name}`, sub: cur ? formatDayLabel(cur.date) : '' };
    case 'replace':
      return { icon: 'create-outline' as const, color: C.warn, title: `${name} → ${c.session.title}`, sub: `${formatDayLabel(c.session.date)} · ${sessionSubtitle({ ...c.session, id: '', status: 'planned', source: 'ai', updatedAt: '', run: c.session.run }, units)}` };
    case 'create':
      return { icon: 'add-circle-outline' as const, color: C.ok, title: `Add ${c.session.title}`, sub: `${formatDayLabel(c.session.date)} · ${sessionSubtitle({ ...c.session, id: '', status: 'planned', source: 'ai', updatedAt: '', run: c.session.run }, units)}` };
  }
}

export default function ProposalReview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const rec = useStore((s) => s.recommendations.find((r) => r.id === id));
  const sessions = useStore((s) => s.sessions);
  const units = useStore((s) => s.profile?.units ?? 'metric');
  const [excluded, setExcluded] = useState<number[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const byId = useMemo(() => new Map(sessions.map((s) => [s.id, s])), [sessions]);

  const preview = useMemo(() => {
    if (!rec) return undefined;
    const st = useStore.getState();
    return previewProposal(sessions, rec.proposal, guardCtx(st), excluded, rec.source === 'ai' ? 'ai' : 'deterministic');
  }, [rec, sessions, excluded]);

  if (!rec || !preview) {
    return (
      <Screen>
        <Row className="mt-2"><IconButton icon="close" label="Close" onPress={() => router.back()} /></Row>
        <Text className="mt-4 text-[16px] text-muted">Suggestion not found.</Text>
      </Screen>
    );
  }
  const decided = rec.status !== 'pending';
  const changedDates = [...new Set(preview.sessions.filter((s) => preview.changedIds.has(s.id)).map((s) => s.date))].sort();

  return (
    <Screen edges={['top', 'bottom']}>
      <Row className="mb-2 mt-2 justify-between">
        <View style={{ backgroundColor: `${C.accent}1F` }} className="flex-row items-center gap-1.5 rounded-full px-3 py-1.5">
          <Ionicons name={rec.source === 'ai' ? 'sparkles' : 'git-branch-outline'} size={14} color={C.accent} />
          <Text className="text-[12px] font-semibold text-accent">{rec.source === 'ai' ? 'AI coach suggestion' : 'Planner suggestion'}</Text>
        </View>
        <IconButton icon="close" label="Close" onPress={() => router.back()} />
      </Row>
      <Text className="mt-2 text-[28px] font-bold tracking-tight text-ink">{rec.proposal.title}</Text>
      <Text className="mb-4 mt-2 text-[15px] leading-6 text-muted">{rec.proposal.summary}</Text>

      {decided ? <Banner tone={rec.status === 'approved' ? 'ok' : 'info'} text={rec.status === 'approved' ? 'Approved and saved to your plan.' : 'You rejected this suggestion.'} /> : null}
      {preview.warnings.map((w, i) => <Banner key={i} tone={w.severity === 'block' ? 'danger' : w.severity === 'warn' ? 'warn' : 'info'} text={w.message} />)}
      {[...preview.errors, ...errors].map((e, i) => <Banner key={`e${i}`} tone="warn" text={e} />)}

      <Section title={`Changes (${rec.proposal.changes.length - excluded.length}/${rec.proposal.changes.length})`}>
        {rec.proposal.changes.map((c, i) => {
          const d = describeChange(c, byId, units);
          const on = !excluded.includes(i);
          return (
            <Pressable
              key={i}
              disabled={decided}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() => { tap(); setExcluded(on ? [...excluded, i] : excluded.filter((x) => x !== i)); }}
              className={`mb-2 flex-row items-center gap-3 rounded-2xl border border-line bg-card p-3.5 ${on ? '' : 'opacity-45'}`}
            >
              <Ionicons name={d.icon} size={22} color={d.color} />
              <View className="flex-1">
                <Text className="text-[15px] font-semibold text-ink" numberOfLines={2}>{d.title}</Text>
                <Text className="mt-0.5 text-[13px] text-muted" numberOfLines={2}>{d.sub}</Text>
              </View>
              {!decided ? <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? C.accent : C.faint} /> : null}
            </Pressable>
          );
        })}
      </Section>

      {rec.proposal.rationale.length ? (
        <Section title="Why">
          {rec.proposal.rationale.map((r, i) => (
            <Row key={i} className="mb-2 items-start gap-2">
              <Text className="text-accent">•</Text>
              <Text className="flex-1 text-[15px] leading-5 text-ink">{r}</Text>
            </Row>
          ))}
        </Section>
      ) : null}

      {changedDates.length && !decided ? (
        <Section title="Preview">
          {changedDates.map((d) => (
            <View key={d} className="mb-2">
              <Text className="mb-1.5 text-[13px] font-semibold text-muted">{formatDayLabel(d)}</Text>
              {preview.sessions.filter((s) => s.date === d).map((s) => <SessionRow key={s.id} s={s} units={units} />)}
            </View>
          ))}
        </Section>
      ) : null}

      {!decided ? (
        <View className="gap-2.5">
          <Button
            label="Approve & save"
            icon="checkmark"
            size="lg"
            disabled={excluded.length === rec.proposal.changes.length}
            onPress={() => {
              const res = useStore.getState().approveRecommendation(rec.id, excluded);
              if (res.errors.length) setErrors(res.errors);
              success();
              router.back();
            }}
          />
          <Button label="Reject" variant="secondary" onPress={() => { useStore.getState().rejectRecommendation(rec.id); router.back(); }} />
          <Text className="mt-1 text-center text-[12px] text-faint">Untick any change you don’t want. Everything stays editable after saving.</Text>
        </View>
      ) : null}
    </Screen>
  );
}
