import type { District } from '../../shared/districts.ts';

/** Each district paints the sky and the rooftops its own way. */
export type Palette = {
  readonly skyTop: string;
  readonly skyBottom: string;
  readonly skyline: string;
  readonly haze: string;
};

export const PALETTES: Readonly<Record<District, Palette>> = {
  harbor: {
    skyTop: '#0c2036',
    skyBottom: '#1f5a66',
    skyline: '#061520',
    haze: '#7fe3d4',
  },
  oldtown: {
    skyTop: '#1c1030',
    skyBottom: '#5a2a45',
    skyline: '#0e0818',
    haze: '#ffb36b',
  },
  observatory: {
    skyTop: '#0a1133',
    skyBottom: '#2d3c86',
    skyline: '#070b1e',
    haze: '#bcacff',
  },
};

/** Fixed star positions so the sky is identical for everyone and never jitters. */
export const STARS: ReadonlyArray<readonly [number, number, number]> = [
  [0.06, 0.18, 0.9],
  [0.13, 0.42, 0.6],
  [0.2, 0.12, 1.1],
  [0.27, 0.3, 0.5],
  [0.34, 0.09, 0.8],
  [0.41, 0.24, 0.6],
  [0.47, 0.5, 0.4],
  [0.54, 0.14, 1],
  [0.61, 0.36, 0.6],
  [0.68, 0.08, 0.7],
  [0.74, 0.27, 0.9],
  [0.81, 0.47, 0.5],
  [0.87, 0.16, 1.2],
  [0.93, 0.38, 0.6],
  [0.98, 0.1, 0.7],
  [0.03, 0.55, 0.4],
  [0.58, 0.58, 0.5],
  [0.9, 0.6, 0.4],
];
