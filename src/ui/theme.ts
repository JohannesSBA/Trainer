// JS mirror of tailwind.config.js colors for SVG, icons and navigation.
export const C = {
  bg: '#09090B',
  surface: '#121216',
  card: '#18181D',
  elevated: '#202027',
  line: '#2A2A32',
  ink: '#F4F4F6',
  muted: '#8C8C99',
  faint: '#5A5A66',
  accent: '#C8F560',
  run: '#FF7A45',
  recover: '#7DD3FC',
  warn: '#FBBF24',
  danger: '#F87171',
  ok: '#4ADE80',
} as const;

export const kindColor = (kind: 'strength' | 'run' | 'rest' | 'mobility') =>
  kind === 'strength' ? C.accent : kind === 'run' ? C.run : C.recover;
