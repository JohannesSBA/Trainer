import type { Equipment, Exercise, MuscleGroup } from './types';

type E = Omit<Exercise, 'id'> & { id: string };

const ex = (
  id: string,
  name: string,
  primary: MuscleGroup,
  secondary: MuscleGroup[],
  equipment: Equipment[],
  region: Exercise['region'],
  pattern: Exercise['pattern'],
  compound: boolean,
): E => ({ id, name, primary, secondary, equipment, region, pattern, compound });

/** Built-in exercise library. IDs are stable slugs shared with the database seed. */
export const EXERCISES: Exercise[] = [
  // Chest
  ex('bench_press', 'Barbell Bench Press', 'chest', ['triceps', 'shoulders'], ['barbell', 'bench'], 'upper', 'horizontal_push', true),
  ex('incline_db_press', 'Incline Dumbbell Press', 'chest', ['shoulders', 'triceps'], ['dumbbell', 'bench'], 'upper', 'horizontal_push', true),
  ex('db_bench_press', 'Dumbbell Bench Press', 'chest', ['triceps', 'shoulders'], ['dumbbell', 'bench'], 'upper', 'horizontal_push', true),
  ex('machine_chest_press', 'Machine Chest Press', 'chest', ['triceps'], ['machine'], 'upper', 'horizontal_push', true),
  ex('cable_fly', 'Cable Fly', 'chest', [], ['cable'], 'upper', 'isolation', false),
  ex('push_up', 'Push-Up', 'chest', ['triceps', 'core'], ['bodyweight'], 'upper', 'horizontal_push', true),
  ex('dip', 'Dip', 'chest', ['triceps'], ['bodyweight'], 'upper', 'vertical_push', true),
  // Back
  ex('pull_up', 'Pull-Up', 'back', ['biceps'], ['pullup_bar'], 'upper', 'vertical_pull', true),
  ex('lat_pulldown', 'Lat Pulldown', 'back', ['biceps'], ['cable', 'machine'], 'upper', 'vertical_pull', true),
  ex('barbell_row', 'Barbell Row', 'back', ['biceps'], ['barbell'], 'upper', 'horizontal_pull', true),
  ex('db_row', 'One-Arm Dumbbell Row', 'back', ['biceps'], ['dumbbell', 'bench'], 'upper', 'horizontal_pull', true),
  ex('cable_row', 'Seated Cable Row', 'back', ['biceps'], ['cable'], 'upper', 'horizontal_pull', true),
  ex('chest_supported_row', 'Chest-Supported Row', 'back', ['biceps'], ['dumbbell', 'bench'], 'upper', 'horizontal_pull', true),
  ex('band_row', 'Band Row', 'back', ['biceps'], ['bands'], 'upper', 'horizontal_pull', true),
  ex('inverted_row', 'Inverted Row', 'back', ['biceps'], ['bodyweight'], 'upper', 'horizontal_pull', true),
  // Shoulders
  ex('ohp', 'Overhead Press', 'shoulders', ['triceps'], ['barbell'], 'upper', 'vertical_push', true),
  ex('db_shoulder_press', 'Seated Dumbbell Press', 'shoulders', ['triceps'], ['dumbbell'], 'upper', 'vertical_push', true),
  ex('lateral_raise', 'Lateral Raise', 'shoulders', [], ['dumbbell'], 'upper', 'isolation', false),
  ex('face_pull', 'Face Pull', 'shoulders', ['back'], ['cable'], 'upper', 'isolation', false),
  ex('pike_push_up', 'Pike Push-Up', 'shoulders', ['triceps'], ['bodyweight'], 'upper', 'vertical_push', true),
  // Arms
  ex('db_curl', 'Dumbbell Curl', 'biceps', [], ['dumbbell'], 'upper', 'isolation', false),
  ex('cable_curl', 'Cable Curl', 'biceps', [], ['cable'], 'upper', 'isolation', false),
  ex('hammer_curl', 'Hammer Curl', 'biceps', [], ['dumbbell'], 'upper', 'isolation', false),
  ex('triceps_pushdown', 'Triceps Pushdown', 'triceps', [], ['cable'], 'upper', 'isolation', false),
  ex('overhead_triceps', 'Overhead Triceps Extension', 'triceps', [], ['dumbbell'], 'upper', 'isolation', false),
  // Legs
  ex('back_squat', 'Back Squat', 'quads', ['glutes', 'core'], ['barbell'], 'lower', 'squat', true),
  ex('front_squat', 'Front Squat', 'quads', ['glutes', 'core'], ['barbell'], 'lower', 'squat', true),
  ex('goblet_squat', 'Goblet Squat', 'quads', ['glutes'], ['dumbbell', 'kettlebell'], 'lower', 'squat', true),
  ex('leg_press', 'Leg Press', 'quads', ['glutes'], ['machine'], 'lower', 'squat', true),
  ex('deadlift', 'Deadlift', 'hamstrings', ['glutes', 'back'], ['barbell'], 'lower', 'hinge', true),
  ex('rdl', 'Romanian Deadlift', 'hamstrings', ['glutes'], ['barbell'], 'lower', 'hinge', true),
  ex('db_rdl', 'Dumbbell Romanian Deadlift', 'hamstrings', ['glutes'], ['dumbbell'], 'lower', 'hinge', true),
  ex('kb_swing', 'Kettlebell Swing', 'glutes', ['hamstrings'], ['kettlebell'], 'lower', 'hinge', true),
  ex('hip_thrust', 'Hip Thrust', 'glutes', ['hamstrings'], ['barbell', 'bench'], 'lower', 'hinge', true),
  ex('bulgarian_split_squat', 'Bulgarian Split Squat', 'quads', ['glutes'], ['dumbbell', 'bench'], 'lower', 'lunge', true),
  ex('walking_lunge', 'Walking Lunge', 'quads', ['glutes'], ['dumbbell'], 'lower', 'lunge', true),
  ex('bw_split_squat', 'Split Squat', 'quads', ['glutes'], ['bodyweight'], 'lower', 'lunge', true),
  ex('leg_curl', 'Leg Curl', 'hamstrings', [], ['machine'], 'lower', 'isolation', false),
  ex('leg_extension', 'Leg Extension', 'quads', [], ['machine'], 'lower', 'isolation', false),
  ex('calf_raise', 'Standing Calf Raise', 'calves', [], ['bodyweight', 'machine', 'dumbbell'], 'lower', 'isolation', false),
  ex('glute_bridge', 'Glute Bridge', 'glutes', ['hamstrings'], ['bodyweight'], 'lower', 'hinge', false),
  // Core
  ex('plank', 'Plank', 'core', [], ['bodyweight'], 'core', 'core', false),
  ex('hanging_leg_raise', 'Hanging Leg Raise', 'core', [], ['pullup_bar'], 'core', 'core', false),
  ex('cable_crunch', 'Cable Crunch', 'core', [], ['cable'], 'core', 'core', false),
  ex('dead_bug', 'Dead Bug', 'core', [], ['bodyweight'], 'core', 'core', false),
  ex('pallof_press', 'Pallof Press', 'core', [], ['cable', 'bands'], 'core', 'core', false),
  ex('farmer_carry', "Farmer's Carry", 'core', ['back'], ['dumbbell', 'kettlebell'], 'core', 'carry', true),
];

const BY_ID = new Map(EXERCISES.map((e) => [e.id, e]));

export function getExercise(id: string, custom: Exercise[] = []): Exercise | undefined {
  return BY_ID.get(id) ?? custom.find((c) => c.id === id);
}

export function exerciseName(id: string, custom: Exercise[] = []): string {
  return getExercise(id, custom)?.name ?? id.replace(/_/g, ' ');
}

/**
 * An exercise is available when the user owns one of its main implements.
 * A bench is a hard requirement on top of that (e.g. barbell AND bench).
 */
export function isAvailable(e: Exercise, equipment: Equipment[]): boolean {
  const owned = new Set<Equipment>([...equipment, 'bodyweight']);
  if (e.equipment.includes('bench') && !owned.has('bench')) return false;
  const main = e.equipment.filter((q) => q !== 'bench');
  return main.length === 0 || main.some((q) => owned.has(q));
}

export const MUSCLE_LABEL: Record<MuscleGroup, string> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  biceps: 'Biceps',
  triceps: 'Triceps',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  glutes: 'Glutes',
  calves: 'Calves',
  core: 'Core',
};
