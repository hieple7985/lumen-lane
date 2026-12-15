import type { District } from '../../shared/districts.ts';
import { PALETTES, STARS } from './theme.ts';

type Roof = 'flat' | 'gable' | 'dome' | 'spire' | 'mast' | 'beacon';

type Building = {
  readonly x: number;
  readonly w: number;
  readonly h: number;
  readonly roof: Roof;
  /** Window grid on the facade. */
  readonly cols: number;
  readonly rows: number;
};

const W = 1200;
const H = 260;
const GROUND = H;

/** Hand-placed skylines, one per district. Masts and beacons carry no windows. */
const LAYOUTS: Readonly<Record<District, readonly Building[]>> = {
  harbor: [
    { x: 10, w: 118, h: 92, roof: 'flat', cols: 4, rows: 2 },
    { x: 146, w: 92, h: 136, roof: 'gable', cols: 3, rows: 4 },
    { x: 262, w: 46, h: 214, roof: 'mast', cols: 0, rows: 0 },
    { x: 334, w: 142, h: 104, roof: 'flat', cols: 5, rows: 3 },
    { x: 498, w: 100, h: 148, roof: 'gable', cols: 3, rows: 4 },
    { x: 622, w: 46, h: 188, roof: 'mast', cols: 0, rows: 0 },
    { x: 700, w: 128, h: 88, roof: 'flat', cols: 4, rows: 2 },
    { x: 852, w: 108, h: 126, roof: 'gable', cols: 3, rows: 4 },
    { x: 988, w: 66, h: 176, roof: 'beacon', cols: 1, rows: 4 },
    { x: 1080, w: 110, h: 96, roof: 'flat', cols: 3, rows: 2 },
  ],
  oldtown: [
    { x: 8, w: 104, h: 118, roof: 'gable', cols: 3, rows: 4 },
    { x: 132, w: 96, h: 96, roof: 'gable', cols: 3, rows: 3 },
    { x: 250, w: 70, h: 210, roof: 'spire', cols: 1, rows: 5 },
    { x: 342, w: 132, h: 124, roof: 'gable', cols: 4, rows: 4 },
    { x: 498, w: 92, h: 88, roof: 'flat', cols: 3, rows: 2 },
    { x: 614, w: 118, h: 142, roof: 'gable', cols: 4, rows: 4 },
    { x: 754, w: 84, h: 100, roof: 'gable', cols: 3, rows: 3 },
    { x: 862, w: 64, h: 196, roof: 'spire', cols: 1, rows: 5 },
    { x: 948, w: 120, h: 110, roof: 'gable', cols: 4, rows: 3 },
    { x: 1092, w: 100, h: 130, roof: 'flat', cols: 3, rows: 4 },
  ],
  observatory: [
    { x: 8, w: 120, h: 104, roof: 'dome', cols: 4, rows: 3 },
    { x: 152, w: 84, h: 150, roof: 'flat', cols: 3, rows: 4 },
    { x: 266, w: 180, h: 118, roof: 'dome', cols: 6, rows: 3 },
    { x: 476, w: 78, h: 92, roof: 'gable', cols: 3, rows: 2 },
    { x: 586, w: 150, h: 132, roof: 'dome', cols: 5, rows: 4 },
    { x: 768, w: 90, h: 176, roof: 'spire', cols: 2, rows: 5 },
    { x: 890, w: 130, h: 100, roof: 'dome', cols: 4, rows: 3 },
    { x: 1048, w: 144, h: 124, roof: 'flat', cols: 5, rows: 4 },
  ],
};

/** A stable scattered order, so windows come on all over town instead of left to right. */
const STRIDE = 7919;

function windowCount(buildings: readonly Building[]): number {
  return buildings.reduce(
    (sum, building) => sum + building.cols * building.rows,
    0
  );
}

function roofPath(building: Building): {
  readonly tag: 'path' | 'ellipse';
  readonly d: string;
  readonly cy?: number;
  readonly rx?: number;
  readonly ry?: number;
} {
  const top = GROUND - building.h;
  const middle = building.x + building.w / 2;
  switch (building.roof) {
    case 'gable':
      return {
        tag: 'path',
        d: `M${building.x - 6} ${top + 2} L${middle} ${top - building.w * 0.42} L${building.x + building.w + 6} ${top + 2} Z`,
      };
    case 'dome':
      return {
        tag: 'ellipse',
        d: '',
        cy: top,
        rx: building.w / 2 + 6,
        ry: building.w * 0.36,
      };
    case 'spire':
      return {
        tag: 'path',
        d: `M${building.x - 4} ${top + 4} L${middle} ${top - building.w * 0.9} L${building.x + building.w + 4} ${top + 4} Z`,
      };
    default:
      return { tag: 'path', d: '' };
  }
}

/**
 * The skyline behind the board. Its windows come on one by one as lamps are
 * lit, so the whole town visibly wakes up while the player works.
 */
export function Town({
  district,
  lit,
  lamps,
  litFraction,
  className = '',
  testId,
}: {
  readonly district: District;
  /** Lamps lit so far. */
  readonly lit: number;
  /** Lamps on tonight's board. */
  readonly lamps: number;
  /** Override for screens without a board (0 = dark, 1 = fully lit). */
  readonly litFraction?: number;
  readonly className?: string;
  readonly testId: string;
}) {
  const palette = PALETTES[district];
  const buildings = LAYOUTS[district];
  const total = windowCount(buildings);
  const fraction = Math.max(
    0,
    Math.min(1, litFraction ?? (lamps === 0 ? 0 : lit / lamps))
  );
  const litWindows = Math.round(total * fraction);
  const litRank = new Map<number, number>();
  for (let order = 0; order < litWindows; order++) {
    litRank.set((order * STRIDE) % total, order);
  }
  const gradientId = `dp-sky-${testId}`;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMax slice"
      className={className}
      aria-hidden="true"
      data-testid={testId}
      data-lit-windows={litWindows}
      data-total-windows={total}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={palette.skyTop} />
          <stop offset="1" stopColor={palette.skyBottom} />
        </linearGradient>
        <radialGradient id={`${gradientId}-moon`}>
          <stop
            offset="0"
            stopColor="var(--color-lamp-200)"
            stopOpacity="0.55"
          />
          <stop offset="1" stopColor="var(--color-lamp-200)" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width={W} height={H} fill={`url(#${gradientId})`} />
      {STARS.map(([sx, sy, size], index) => (
        <circle
          key={index}
          cx={sx * W}
          cy={sy * H * 0.8}
          r={1.6 * size}
          fill="var(--color-cream-100)"
          opacity={0.8}
          className={index % 4 === 0 ? 'dp-breathe' : undefined}
        />
      ))}
      <circle cx={1010} cy={64} r={90} fill={`url(#${gradientId}-moon)`} />
      <circle cx={1010} cy={64} r={26} fill="var(--color-cream-100)" />
      <circle cx={1021} cy={56} r={22} fill={palette.skyTop} />

      {/* Far silhouettes first, then the street the lamps stand on. */}
      <path
        d={`M0 ${GROUND} L0 ${GROUND - 70} Q${W * 0.12} ${GROUND - 150} ${W * 0.26} ${GROUND - 84} T${W * 0.56} ${GROUND - 96} T${W * 0.82} ${GROUND - 72} T${W} ${GROUND - 92} L${W} ${GROUND} Z`}
        fill={palette.skyline}
        opacity={0.55}
      />

      {buildings.map((building, index) => {
        const top = GROUND - building.h;
        const roof = roofPath(building);
        const margin = 14;
        const cellW =
          building.cols === 0 ? 0 : (building.w - margin * 2) / building.cols;
        const cellH =
          building.rows === 0
            ? 0
            : (building.h - margin * 2 - 8) / building.rows;
        const windowW = Math.max(4, Math.min(12, cellW * 0.5));
        const windowH = Math.max(5, Math.min(13, cellH * 0.55));
        const windows: {
          readonly key: string;
          readonly x: number;
          readonly y: number;
          readonly rank: number;
        }[] = [];
        for (let row = 0; row < building.rows; row++) {
          for (let col = 0; col < building.cols; col++) {
            const order =
              buildings
                .slice(0, index)
                .reduce((sum, item) => sum + item.cols * item.rows, 0) +
              row * building.cols +
              col;
            const rank = litRank.get(order % total);
            windows.push({
              key: `${index}-${row}-${col}`,
              x: building.x + margin + col * cellW + (cellW - windowW) / 2,
              y: top + margin + 6 + row * cellH + (cellH - windowH) / 2,
              rank: rank === undefined ? -1 : rank,
            });
          }
        }
        return (
          <g key={index}>
            <rect
              x={building.x}
              y={top}
              width={building.w}
              height={building.h}
              fill={palette.skyline}
            />
            {roof.tag === 'path' && roof.d && (
              <path d={roof.d} fill={palette.skyline} />
            )}
            {roof.tag === 'ellipse' && (
              <ellipse
                cx={building.x + building.w / 2}
                cy={roof.cy}
                rx={roof.rx}
                ry={roof.ry}
                fill={palette.skyline}
              />
            )}
            {building.roof === 'mast' && (
              <>
                <line
                  x1={building.x + building.w / 2}
                  y1={top - 34}
                  x2={building.x + building.w / 2}
                  y2={GROUND}
                  stroke={palette.skyline}
                  strokeWidth={5}
                />
                <line
                  x1={building.x - 14}
                  y1={top + 30}
                  x2={building.x + building.w + 14}
                  y2={top + 30}
                  stroke={palette.skyline}
                  strokeWidth={5}
                />
                <line
                  x1={building.x + 2}
                  y1={top + 78}
                  x2={building.x + building.w - 2}
                  y2={top + 78}
                  stroke={palette.skyline}
                  strokeWidth={4}
                />
              </>
            )}
            {building.roof === 'beacon' && (
              <>
                <rect
                  x={building.x + 8}
                  y={top + 30}
                  width={building.w - 16}
                  height={12}
                  fill="var(--color-flame-500)"
                  opacity={0.85}
                />
                <rect
                  x={building.x + 8}
                  y={top + 76}
                  width={building.w - 16}
                  height={12}
                  fill="var(--color-flame-500)"
                  opacity={0.85}
                />
                <rect
                  x={building.x + 6}
                  y={top - 30}
                  width={building.w - 12}
                  height={32}
                  rx={6}
                  fill={palette.skyline}
                />
                <circle
                  cx={building.x + building.w / 2}
                  cy={top - 14}
                  r={10}
                  fill="var(--color-lamp-400)"
                  className={fraction > 0 ? undefined : 'dp-breathe'}
                />
              </>
            )}
            {windows.map((window) => (
              <rect
                key={window.key}
                x={window.x}
                y={window.y}
                width={windowW}
                height={windowH}
                rx={1.5}
                fill={
                  window.rank >= 0
                    ? 'var(--color-lamp-300)'
                    : 'var(--color-night-950)'
                }
                opacity={window.rank >= 0 ? 1 : 0.55}
                className={
                  window.rank >= 0 && window.rank >= litWindows - 1
                    ? 'dp-window-on'
                    : undefined
                }
              />
            ))}
          </g>
        );
      })}
      <rect
        y={GROUND - 3}
        width={W}
        height={3}
        fill={palette.haze}
        opacity={0.35}
      />
    </svg>
  );
}
