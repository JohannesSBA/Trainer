// Local reminders. Rebuilt from the plan whenever it changes, so completed or
// moved sessions never trigger stale reminders. Tone is informative, not guilt-driven.
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { addDays, parseISODate, today } from '@/domain/dates';
import type { ScheduledSession } from '@/domain/types';
import type { NotificationPrefs } from '@/state/store';

const TAG = 'trainer';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  const req = await Notifications.requestPermissionsAsync();
  return req.granted;
}

const at = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  const d = parseISODate(date);
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
};

async function schedule(title: string, body: string, date: Date) {
  if (date.getTime() <= Date.now() + 60_000) return;
  await Notifications.scheduleNotificationAsync({
    content: { title, body, data: { tag: TAG } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
  });
}

/** Cancel and recreate all Trainer reminders for the next 7 days. */
export async function rescheduleReminders(prefs: NotificationPrefs, sessions: ScheduledSession[]) {
  if (Platform.OS === 'web') return;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.filter((n) => n.content.data?.tag === TAG).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
  if (!prefs.enabled) return;
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) return;

  const t = today();
  for (let i = 0; i < 7; i++) {
    const d = addDays(t, i);
    const day = sessions.filter((s) => s.date === d && s.status === 'planned' && s.kind !== 'rest');
    if (!day.length) continue;
    if (prefs.dailyWorkout) {
      await schedule('Today’s training', day.map((s) => s.title).join(' + '), at(d, prefs.dailyTime));
    }
    const keyRun = day.find((s) => s.kind === 'run' && ['long', 'tempo', 'intervals', 'race', 'hills'].includes(s.run?.runType ?? ''));
    if (prefs.runReminder && keyRun) {
      await schedule('Tomorrow: ' + keyRun.title, 'A good night’s sleep and some carbs tonight will help.', at(addDays(d, -1), '19:30'));
    }
    if (prefs.missedNudge) {
      await schedule('Still time today', `${day[0].title} is open. Short on time? Ask the coach for a shorter version — or move it.`, at(d, '19:00'));
    }
  }
  if (prefs.weeklyReview) {
    await Notifications.scheduleNotificationAsync({
      content: { title: 'Your weekly review is ready', body: 'See what improved and what changes next week.', data: { tag: TAG } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: 2, hour: 8, minute: 0 }, // Monday (1 = Sunday)
    });
  }
  if (prefs.planChanges) {
    await Notifications.scheduleNotificationAsync({
      content: { title: 'Next week is planned', body: 'Take a look and adjust anything that doesn’t fit your schedule.', data: { tag: TAG } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: 1, hour: 18, minute: 0 }, // Sunday
    });
  }
}
