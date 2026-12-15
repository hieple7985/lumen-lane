/**
 * Districts are the three corners of the town. Each one has its own skyline and
 * palette (client) and its own names for the lamp stops (shared, because share
 * comments mention the last stop that lit).
 *
 * Which district gets lit is decided by the votes cast the night before.
 */

export const DISTRICTS = ['harbor', 'oldtown', 'observatory'] as const;

export type District = (typeof DISTRICTS)[number];

export type DistrictInfo = {
  readonly id: District;
  readonly label: string;
  readonly blurb: string;
  /** Names of the lamp stops, in stop order. */
  readonly stops: readonly string[];
};

export const DISTRICT_INFO: Readonly<Record<District, DistrictInfo>> = {
  harbor: {
    id: 'harbor',
    label: 'The Harbor',
    blurb: 'Masts, buoys and one stubborn lighthouse',
    stops: [
      'Lighthouse',
      'Boathouse',
      'Fish Market',
      'Pier 4',
      'Bait Shop',
      'Ferry Dock',
    ],
  },
  oldtown: {
    id: 'oldtown',
    label: 'Old Town',
    blurb: 'Crooked roofs and cobbled lanes',
    stops: [
      'Bakery',
      'Chapel',
      'Clock Tower',
      'Bookshop',
      'Tavern',
      'Bell Loft',
    ],
  },
  observatory: {
    id: 'observatory',
    label: 'The Observatory',
    blurb: 'Domes, telescopes and a hill of stars',
    stops: [
      'Big Dome',
      'Star Library',
      'Meridian Hall',
      'Lens Room',
      "Keeper's Cottage",
      'Sun Gate',
    ],
  },
};

export function isDistrict(value: unknown): value is District {
  return (
    typeof value === 'string' &&
    (DISTRICTS as readonly string[]).includes(value)
  );
}

/** Used when nobody voted: a fixed rotation so the default still feels varied. */
export function defaultDistrict(date: string): District {
  let sum = 0;
  for (let i = 0; i < date.length; i++) sum += date.charCodeAt(i);
  return DISTRICTS[sum % DISTRICTS.length] ?? 'harbor';
}

/** Winner of a tally; ties resolve in the fixed district order. */
export function pickDistrict(
  tally: Readonly<Record<string, number>>
): District | null {
  let best: District | null = null;
  let bestVotes = 0;
  for (const district of DISTRICTS) {
    const votes = tally[district] ?? 0;
    if (votes > bestVotes) {
      best = district;
      bestVotes = votes;
    }
  }
  return best;
}

export function emptyTally(): Record<District, number> {
  return { harbor: 0, oldtown: 0, observatory: 0 };
}

/** Name of a lamp stop; falls back to a plain label when a stop number has no name. */
export function stopName(district: District, stop: number): string {
  const names = DISTRICT_INFO[district].stops;
  return names[stop - 1] ?? `Stop ${stop}`;
}
