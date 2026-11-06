// Navigation-level actions shared across screens.
import { router } from 'expo-router';

import type { Proposal } from '@/domain/ai-schemas';
import type { ScheduledSession } from '@/domain/types';
import { useStore } from '@/state/store';

export function startSession(s: ScheduledSession) {
  if (s.kind === 'strength') {
    const st = useStore.getState();
    const active = st.activeWorkoutId ? st.workouts.find((w) => w.id === st.activeWorkoutId && !w.endedAt) : undefined;
    const id = active?.scheduledSessionId === s.id ? active.id : st.startWorkout({ scheduledSessionId: s.id });
    router.push(`/workout/${id}`);
  } else if (s.kind === 'run') {
    router.push({ pathname: '/run/live', params: { sessionId: s.id } });
  }
}

export function startBlankWorkout(templateId?: string) {
  const st = useStore.getState();
  const id = st.startWorkout({ templateId, title: templateId ? undefined : 'Freestyle Workout' });
  router.push(`/workout/${id}`);
}

/** Store a proposal as a pending recommendation and open its review screen. */
export function reviewProposal(p: Proposal, source: 'ai' | 'deterministic' = 'deterministic') {
  const rec = useStore.getState().addRecommendation(p, source);
  router.push(`/proposal/${rec.id}`);
  return rec;
}
