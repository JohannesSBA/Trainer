import type { Units } from './types';

export const KM_PER_MI = 1.609344;
export const LB_PER_KG = 2.20462262;

export function distLabel(units: Units) {
  return units === 'metric' ? 'km' : 'mi';
}
export function weightLabel(units: Units) {
  return units === 'metric' ? 'kg' : 'lb';
}

export function kmToDisplay(km: number, units: Units): number {
  return units === 'metric' ? km : km / KM_PER_MI;
}
export function displayToKm(v: number, units: Units): number {
  return units === 'metric' ? v : v * KM_PER_MI;
}
export function kgToDisplay(kg: number, units: Units): number {
  return units === 'metric' ? kg : kg * LB_PER_KG;
}
export function displayToKg(v: number, units: Units): number {
  return units === 'metric' ? v : v / LB_PER_KG;
}

/** Round to a loadable plate increment in the user's unit. */
export function roundLoad(kg: number, units: Units): number {
  if (units === 'metric') return Math.round(kg / 2.5) * 2.5;
  const lb = Math.round((kg * LB_PER_KG) / 5) * 5;
  return lb / LB_PER_KG;
}

export function formatWeight(kg: number, units: Units, withUnit = true): string {
  const v = kgToDisplay(kg, units);
  const s = Number.isInteger(Math.round(v * 10) / 10) ? String(Math.round(v)) : v.toFixed(1);
  return withUnit ? `${s} ${weightLabel(units)}` : s;
}

export function formatDistance(km: number, units: Units, digits = 2): string {
  return `${kmToDisplay(km, units).toFixed(digits)} ${distLabel(units)}`;
}

export function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

/** Pace in seconds per km → "5:12 /km" (or /mi). */
export function formatPace(secPerKm: number | undefined, units: Units, withUnit = true): string {
  if (!secPerKm || !isFinite(secPerKm) || secPerKm <= 0) return '–:––';
  const perUnit = units === 'metric' ? secPerKm : secPerKm * KM_PER_MI;
  const m = Math.floor(perUnit / 60);
  const s = Math.round(perUnit % 60);
  const str = s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
  return withUnit ? `${str} /${distLabel(units)}` : str;
}

export function paceRange(min: number | undefined, max: number | undefined, units: Units) {
  if (!min && !max) return undefined;
  if (min && max) return `${formatPace(min, units, false)}–${formatPace(max, units)}`;
  return formatPace(min ?? max, units);
}

/** Parse "mm:ss" or "h:mm:ss" into seconds. */
export function parseClock(s: string): number | undefined {
  const parts = s.trim().split(':').map((p) => Number(p));
  if (parts.length === 0 || parts.some((p) => !isFinite(p) || p < 0)) return undefined;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/**
 * Rough running energy estimate (≈1 kcal per kg per km). Always labelled as an
 * estimate in the UI.
 */
export function estimateRunCalories(distanceKm: number, weightKg = 75): number {
  return Math.round(distanceKm * weightKg * 1.0);
}
