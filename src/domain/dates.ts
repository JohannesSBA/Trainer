// Local-date helpers. Dates in the plan are plain "YYYY-MM-DD" strings in the
// user's local time, which avoids timezone drift when a session is moved.
import type { Weekday } from './types';

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function today(): string {
  return toISODate(new Date());
}

export function addDays(date: string, n: number): string {
  const d = parseISODate(date);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

/** Monday = 0 … Sunday = 6 */
export function weekday(date: string): Weekday {
  return ((parseISODate(date).getDay() + 6) % 7) as Weekday;
}

export function startOfWeek(date: string): string {
  return addDays(date, -weekday(date));
}

export function weekDates(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

export function diffDays(a: string, b: string): number {
  return Math.round((parseISODate(a).getTime() - parseISODate(b).getTime()) / 86_400_000);
}

export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const WEEKDAY_LONG = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export function formatDayLabel(date: string, ref: string = today()): string {
  const diff = diffDays(date, ref);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const d = parseISODate(date);
  return `${WEEKDAY_SHORT[weekday(date)]} ${d.toLocaleString('en-US', { month: 'short' })} ${d.getDate()}`;
}

/** Local calendar date (YYYY-MM-DD) of an ISO timestamp. Never slice ISO strings: they are UTC. */
export function localDate(iso: string): string {
  return toISODate(new Date(iso));
}
