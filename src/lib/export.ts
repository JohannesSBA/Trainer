// Export workout and running history as JSON (complete) and CSV (spreadsheet-friendly).
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { exerciseName } from '@/domain/exercises';
import { today } from '@/domain/dates';
import { useStore } from '@/state/store';

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\n');

export function buildExport() {
  const s = useStore.getState();
  const sets = [['date', 'workout', 'exercise', 'set', 'weight_kg', 'reps', 'rpe', 'warmup']];
  for (const w of s.workouts.filter((x) => x.endedAt))
    for (const e of w.exercises)
      e.sets.forEach((x, i) => sets.push([w.startedAt, w.title, exerciseName(e.exerciseId, s.customExercises), String(i + 1), String(x.weightKg), String(x.reps), x.rpe !== undefined ? String(x.rpe) : '', x.warmup ? '1' : '']));
  const runs = [['date', 'type', 'source', 'distance_km', 'duration_sec', 'pace_sec_per_km', 'elevation_gain_m', 'rpe', 'notes']];
  for (const r of s.runs)
    runs.push([r.startedAt, r.runType, r.source, r.distanceKm.toFixed(3), String(r.durationSec), r.distanceKm ? String(Math.round(r.durationSec / r.distanceKm)) : '', r.elevationGainM !== undefined ? String(r.elevationGainM) : '', r.rpe !== undefined ? String(r.rpe) : '', r.notes ?? '']);
  const json = JSON.stringify(
    { exportedAt: new Date().toISOString(), profile: s.profile, plan: s.sessions, workouts: s.workouts, runs: s.runs, recovery: s.recovery, templates: s.templates, customExercises: s.customExercises },
    null,
    2,
  );
  return { json, setsCsv: csv(sets), runsCsv: csv(runs) };
}

export async function shareExport(): Promise<string> {
  const { json, setsCsv, runsCsv } = buildExport();
  const stamp = today();
  if (Platform.OS === 'web') {
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `trainer-export-${stamp}.json`;
    a.click();
    return 'Downloaded JSON export.';
  }
  const files = [
    new File(Paths.cache, `trainer-export-${stamp}.json`),
    new File(Paths.cache, `trainer-sets-${stamp}.csv`),
    new File(Paths.cache, `trainer-runs-${stamp}.csv`),
  ];
  [json, setsCsv, runsCsv].forEach((content, i) => {
    if (files[i].exists) files[i].delete();
    files[i].create();
    files[i].write(content);
  });
  if (!(await Sharing.isAvailableAsync())) return `Saved to ${files[0].uri}`;
  await Sharing.shareAsync(files[0].uri, { mimeType: 'application/json', dialogTitle: 'Export training history (JSON)' });
  await Sharing.shareAsync(files[1].uri, { mimeType: 'text/csv', dialogTitle: 'Export sets (CSV)' });
  await Sharing.shareAsync(files[2].uri, { mimeType: 'text/csv', dialogTitle: 'Export runs (CSV)' });
  return 'Export complete.';
}
