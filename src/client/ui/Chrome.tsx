import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type IconName =
  | 'flame'
  | 'sound-on'
  | 'sound-off'
  | 'reset'
  | 'hint'
  | 'share'
  | 'join'
  | 'clock'
  | 'lamp';

const PATHS: Readonly<Record<IconName, string>> = {
  flame:
    'M12 2c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.2 2-4.2.3 1.6 1.2 2.2 2 2.2 1.4 0 2-1.4 1-4.2-.4-1.3 0-2.6 0-3.8Z',
  'sound-on':
    'M4 9v6h4l5 4V5L8 9H4Zm12.5-1.8a6 6 0 0 1 0 9.6l-1.2-1.6a4 4 0 0 0 0-6.4l1.2-1.6Z',
  'sound-off':
    'M4 9v6h4l5 4V5L8 9H4Zm12 1.4 1.4-1.4 1.6 1.6L20.4 9 22 10.6 20.4 12 22 13.4 20.4 15 19 13.6 17.4 15 16 13.4 17.6 12 16 10.4Z',
  reset: 'M12 5a7 7 0 1 1-6.3 4H8l-3.5-4L1 9h2.5A9 9 0 1 0 12 3v2Z',
  hint: 'M12 2l1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8L12 2Zm6 11 .9 2.6 2.6.9-2.6.9L18 20l-.9-2.6-2.6-.9 2.6-.9L18 13Z',
  share: 'M14 4l7 6-7 6v-4C8 12 5 14 3 18c0-6 4-10 11-10.5V4Z',
  join: 'M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 10c4.4 0 8 2.2 8 5v2H4v-2c0-2.8 3.6-5 8-5Zm6-10v3h3v2h-3v3h-2V8h-3V6h3V3h2Z',
  clock:
    'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm-1 4h2v5.2l3.8 2.2-1 1.7L11 13.5V7Z',
  lamp: 'M11 2h2v3h3l1 3v9l-1 3H8l-1-3V8l1-3h3V2Zm-2 7v7h6V9H9Z',
};

export function Icon({
  name,
  className = '',
}: {
  name: IconName;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-5 w-5 shrink-0 ${className}`}
      aria-hidden="true"
      fill="currentColor"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The game's name with its lamp mark. It is the page's one level-one heading. */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <h1
      className={`inline-flex items-center gap-2 font-display font-bold tracking-wide ${className}`}
    >
      <span className="grid h-7 w-7 place-items-center rounded-full bg-lamp-400 text-night-950">
        <Icon name="lamp" className="h-4 w-4" />
      </span>
      <span className="text-cream-100">Lumen Lane</span>
    </h1>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly variant?: 'primary' | 'ghost';
  readonly testId: string;
  readonly children: ReactNode;
};

export function Button({
  variant = 'ghost',
  testId,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      data-testid={testId}
      className={`dp-button ${variant === 'primary' ? 'dp-button-primary' : 'dp-button-ghost'} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function StreakChip({
  streak,
  testId,
}: {
  streak: number;
  testId: string;
}) {
  return (
    <span
      className="dp-chip"
      data-testid={testId}
      role="status"
      aria-label={`${streak} night streak`}
    >
      <Icon
        name="flame"
        className={`h-4 w-4 ${streak > 0 ? 'text-flame-500' : 'text-mist-500'}`}
      />
      <span aria-hidden="true">{streak}</span>
    </span>
  );
}

export function SoundToggle({
  muted,
  onToggle,
  testId,
}: {
  muted: boolean;
  onToggle: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      className="grid h-11 w-11 place-items-center rounded-full bg-[color-mix(in_srgb,var(--color-mist-300)_12%,transparent)] text-cream-100"
      aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
      aria-pressed={muted}
      onClick={onToggle}
    >
      <Icon name={muted ? 'sound-off' : 'sound-on'} />
    </button>
  );
}

export function Sparks({ count }: { count: 1 | 2 | 3 }) {
  return (
    <span
      className="inline-flex gap-1 text-[1.5rem] leading-none text-lamp-300"
      role="img"
      aria-label={`${count} of 3 sparks`}
    >
      {[1, 2, 3].map((step) => (
        <span
          key={step}
          className={step <= count ? undefined : 'text-night-700'}
        >
          {'\u25cf'}
        </span>
      ))}
    </span>
  );
}
