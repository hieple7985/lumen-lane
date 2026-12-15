/**
 * Tiny synthesised sounds: no audio files to download. The first tap creates
 * the audio context inside the player's gesture, which the browser requires.
 */
import { storage } from './storage.ts';

let context: AudioContext | null = null;
let muted = storage.muted;

const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];

function engine(): AudioContext | null {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    return context;
  } catch {
    return null;
  }
}

function tone(
  frequency: number,
  delay: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'sine'
): void {
  const audio = engine();
  if (!audio) return;
  const start = audio.currentTime + delay;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.02);
}

export const sound = {
  get muted(): boolean {
    return muted;
  },
  setMuted(value: boolean): boolean {
    muted = value;
    storage.setMuted(value);
    return muted;
  },
  /** A mirror turning: a short wooden click. */
  tap(): void {
    if (muted) return;
    tone(420, 0, 0.06, 0.05, 'triangle');
    tone(640, 0.012, 0.05, 0.03, 'triangle');
  },
  /** Each lamp lights a little higher up the scale. */
  lamp(step: number): void {
    if (muted) return;
    tone(SCALE[step % SCALE.length] ?? 659.25, 0, 0.28, 0.09);
  },
  /** The whole town is lit. */
  solve(): void {
    if (muted) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) =>
      tone(frequency, index * 0.11, 0.42, 0.08)
    );
    tone(1318.5, 0.46, 0.7, 0.05);
  },
};
