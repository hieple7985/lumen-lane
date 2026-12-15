import type { KeyboardEvent } from 'react';
import type { Board as BoardState, Trace } from '../../shared/engine.ts';
import { PALETTES } from './theme.ts';
import type { District } from '../../shared/districts.ts';

type Props = {
  readonly board: BoardState;
  readonly district: District;
  /** Loose mirrors that are turned away from their starting orientation. */
  readonly flips: ReadonlySet<number>;
  readonly beam: Trace;
  /** Lamps that are lit right now. */
  readonly lit: readonly number[];
  /** Loose mirror a hint is pointing at. */
  readonly hinted: number | null;
  readonly onMirrorTap: (index: number) => void;
};

const PALETTE = {
  ground: 'var(--color-night-800)',
  edge: 'var(--color-mist-300)',
  grid: 'var(--color-mist-500)',
  beam: 'var(--color-lamp-200)',
  glass: 'var(--color-cream-100)',
  frame: 'var(--color-lamp-400)',
  fixed: 'var(--color-night-700)',
  rivet: 'var(--color-mist-500)',
  lampOff: 'var(--color-night-700)',
  lampOn: 'var(--color-lamp-400)',
  flame: 'var(--color-flame-500)',
} as const;

function Mirror({
  index,
  x,
  y,
  slash,
  locked,
  hinted,
  onTap,
}: {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly slash: boolean;
  readonly locked: boolean;
  readonly hinted: boolean;
  readonly onTap: (index: number) => void;
}) {
  const press = (): void => onTap(index);
  const keyDown = (event: KeyboardEvent<SVGGElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onTap(index);
    }
  };
  return (
    <g transform={`translate(${x + 0.5} ${y + 0.5})`}>
      {hinted && (
        <circle
          r={0.46}
          fill="none"
          stroke={PALETTE.beam}
          strokeWidth={0.07}
          className="dp-hint-pulse"
          data-testid={`dp_game-mirror-${index}-hint`}
        />
      )}
      {locked ? (
        // A fixed mirror is scenery: it is described, but never focusable.
        <g
          role="img"
          aria-label="Fixed mirror"
          data-testid={`dp_game-mirror-${index}-fixed`}
        >
          <g
            className="dp-mirror"
            style={{ transform: `rotate(${slash ? -45 : 45}deg)` }}
          >
            <rect
              x={-0.34}
              y={-0.055}
              width={0.68}
              height={0.11}
              rx={0.055}
              fill={PALETTE.fixed}
              stroke={PALETTE.rivet}
              strokeWidth={0.035}
            />
            <circle cx={-0.26} r={0.035} fill={PALETTE.rivet} />
            <circle cx={0.26} r={0.035} fill={PALETTE.rivet} />
          </g>
        </g>
      ) : (
        <g
          role="button"
          tabIndex={0}
          aria-label={`Loose mirror, ${slash ? 'tilted one way' : 'tilted the other way'}. Press to turn it.`}
          aria-pressed={slash}
          data-testid={`dp_game-mirror-${index}-toggle`}
          onClick={press}
          onKeyDown={keyDown}
        >
          {/* Keyboard focus lights this ring: a CSS outline here would be scaled up by the SVG transform. */}
          <circle
            className="dp-focus-ring"
            r={0.46}
            fill="none"
            stroke={PALETTE.beam}
            strokeWidth={0.06}
            pointerEvents="none"
          />
          {/* The tap area covers the whole block, which is the most it can cover
              without a neighbour's area overlapping it and stealing taps. */}
          <rect x={-0.5} y={-0.5} width={1} height={1} fill="transparent" />
          <g
            className="dp-mirror"
            style={{ transform: `rotate(${slash ? -45 : 45}deg)` }}
          >
            <rect
              x={-0.37}
              y={-0.07}
              width={0.74}
              height={0.14}
              rx={0.07}
              fill={PALETTE.glass}
              stroke={PALETTE.frame}
              strokeWidth={0.045}
            />
            <circle r={0.085} fill={PALETTE.frame} />
          </g>
        </g>
      )}
    </g>
  );
}

function Lamp({
  index,
  x,
  y,
  stop,
  state,
}: {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly stop: number;
  readonly state: 'lit' | 'next' | 'dark';
}) {
  return (
    <g
      transform={`translate(${x + 0.5} ${y + 0.5})`}
      data-testid={`dp_game-lamp-${index}-${state}`}
    >
      {state === 'lit' && (
        <circle r={0.5} fill={PALETTE.lampOn} opacity={0.22} />
      )}
      <circle
        r={0.28}
        className={state === 'lit' ? 'dp-lamp-on' : undefined}
        fill={state === 'lit' ? PALETTE.lampOn : PALETTE.lampOff}
        stroke={state === 'lit' ? PALETTE.beam : PALETTE.edge}
        strokeWidth={0.05}
        strokeOpacity={state === 'lit' ? 1 : 0.6}
      />
      <text
        y={0.105}
        textAnchor="middle"
        fontSize={0.27}
        fontWeight={700}
        fill={
          state === 'lit' ? 'var(--color-night-950)' : 'var(--color-cream-100)'
        }
      >
        {stop}
      </text>
      {/* The next stop on the route wears a soft dashed ring: a hint at where the light is headed. */}
      {state === 'next' && (
        <circle
          r={0.4}
          fill="none"
          stroke={PALETTE.beam}
          strokeWidth={0.035}
          strokeDasharray="0.1 0.11"
          className="dp-breathe"
        />
      )}
    </g>
  );
}

/** The board as a map: ground, beam, lamps, mirrors and the lantern that starts it all. */
export function Board({
  board,
  district,
  flips,
  beam,
  lit,
  hinted,
  onMirrorTap,
}: Props) {
  const { size, cells } = board;
  const nextStop = lit.length + 1;
  const emitterX = board.emitter % size;
  const emitterY = Math.floor(board.emitter / size);
  const totalLamps = cells.reduce(
    (sum, piece) => sum + (piece.t === 'lamp' ? 1 : 0),
    0
  );

  return (
    <svg
      viewBox={`${-0.75} ${-0.75} ${size + 1.5} ${size + 1.5}`}
      className="block h-auto w-full select-none"
      role="group"
      aria-label={`Town map, ${size} by ${size} blocks, ${lit.length} of ${totalLamps} lamps lit`}
      data-testid="dp_game-board"
    >
      <defs>
        <linearGradient id="dp-ground" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={PALETTES[district].skyline} />
          <stop offset="1" stopColor={PALETTE.ground} />
        </linearGradient>
        <filter id="dp-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="0.16" />
        </filter>
      </defs>

      <rect
        x={-0.3}
        y={-0.3}
        width={size + 0.6}
        height={size + 0.6}
        rx={0.5}
        fill="url(#dp-ground)"
        stroke={PALETTE.edge}
        strokeOpacity={0.22}
        strokeWidth={0.04}
      />
      <rect
        x={-0.12}
        y={-0.12}
        width={size + 0.24}
        height={size + 0.24}
        rx={0.36}
        fill={PALETTE.ground}
        stroke={PALETTE.edge}
        strokeOpacity={0.1}
        strokeWidth={0.03}
      />

      <g
        stroke={PALETTE.grid}
        strokeOpacity={0.22}
        strokeWidth={0.018}
        strokeDasharray="0.04 0.09"
      >
        {Array.from({ length: size + 1 }, (_, line) => (
          <g key={line}>
            <line x1={line} y1={0} x2={line} y2={size} />
            <line x1={0} y1={line} x2={size} y2={line} />
          </g>
        ))}
      </g>

      {/* The beam: a wide soft halo under a bright animated core. */}
      <polyline
        points={beam.points.map(([x, y]) => `${x},${y}`).join(' ')}
        fill="none"
        stroke={PALETTE.beam}
        strokeWidth={0.3}
        strokeLinejoin="round"
        strokeLinecap="round"
        opacity={0.22}
        filter="url(#dp-glow)"
      />
      <polyline
        points={beam.points.map(([x, y]) => `${x},${y}`).join(' ')}
        fill="none"
        stroke={PALETTE.beam}
        strokeWidth={0.085}
        strokeLinejoin="round"
        strokeLinecap="round"
        data-testid="dp_game-beam"
      />
      <polyline
        points={beam.points.map(([x, y]) => `${x},${y}`).join(' ')}
        fill="none"
        stroke="var(--color-flame-500)"
        strokeWidth={0.085}
        strokeLinejoin="round"
        strokeLinecap="round"
        className="dp-beam-flow"
      />

      {cells.map((piece, index) => {
        const x = index % size;
        const y = Math.floor(index / size);
        if (piece.t === 'wall') {
          return (
            <rect
              key={index}
              x={x + 0.08}
              y={y + 0.08}
              width={0.84}
              height={0.84}
              rx={0.12}
              fill="var(--color-night-950)"
              stroke={PALETTE.edge}
              strokeOpacity={0.3}
              strokeWidth={0.03}
            />
          );
        }
        if (piece.t === 'mirror') {
          return (
            <Mirror
              key={index}
              index={index}
              x={x}
              y={y}
              // The board is the night's starting layout; a loose mirror shows
              // its current tilt, which the moves change (a fixed one never moves).
              slash={
                piece.locked ? piece.slash : piece.slash !== flips.has(index)
              }
              locked={piece.locked}
              hinted={hinted === index}
              onTap={onMirrorTap}
            />
          );
        }
        if (piece.t === 'lamp') {
          const state = lit.includes(index)
            ? 'lit'
            : piece.n === nextStop
              ? 'next'
              : 'dark';
          return (
            <Lamp
              key={index}
              index={index}
              x={x}
              y={y}
              stop={piece.n}
              state={state}
            />
          );
        }
        return null;
      })}

      {/* The lantern every beam starts from, turned to face its direction. */}
      <g
        transform={`translate(${emitterX + 0.5} ${emitterY + 0.5}) rotate(${board.dir * 90})`}
        data-testid="dp_game-emitter"
      >
        <rect
          x={-0.1}
          y={-0.56}
          width={0.2}
          height={0.16}
          rx={0.05}
          fill={PALETTE.beam}
        />
        <rect
          x={-0.23}
          y={-0.42}
          width={0.46}
          height={0.66}
          rx={0.13}
          fill={PALETTE.fixed}
          stroke={PALETTE.frame}
          strokeWidth={0.05}
        />
        <circle
          cy={-0.06}
          r={0.13}
          fill={PALETTE.flame}
          className="dp-breathe"
        />
      </g>
    </svg>
  );
}
