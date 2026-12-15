/**
 * The few platform effects the game uses, each with a safe fallback so the
 * same build can run in the local preview where `globalThis.devvit` is absent.
 * On Reddit these call the Devvit client SDK directly.
 */
import type { MouseEvent } from 'react';
import {
  navigateTo,
  requestExpandedMode,
  showLoginPrompt,
  showToast,
} from '@devvit/web/client';

function embedded(): boolean {
  const candidate: unknown = Object.getOwnPropertyDescriptor(
    globalThis,
    'devvit'
  )?.value;
  return typeof candidate === 'object' && candidate !== null;
}

export const platform = {
  /** True when the page is embedded in Reddit rather than opened on its own. */
  get embedded(): boolean {
    return embedded();
  },

  /**
   * Opens the expanded game view. Must be called straight from a trusted tap.
   * Outside Reddit there is nothing to expand, so the caller is told to go on.
   */
  expand(
    event: MouseEvent<HTMLElement>,
    entry: string,
    title: string
  ): boolean {
    if (!embedded()) return false;
    requestExpandedMode(event.nativeEvent, entry, { title });
    return true;
  },

  /** Asks Reddit to show its sign-in prompt. Does nothing outside Reddit. */
  login(): void {
    if (embedded()) showLoginPrompt();
  },

  /** Opens a Reddit page such as modmail. Outside Reddit it opens a browser tab. */
  openLink(url: string): void {
    if (embedded()) navigateTo(url);
    else window.open(url, '_blank', 'noopener,noreferrer');
  },

  /** Shows a short message at the bottom of the screen. Does nothing outside Reddit. */
  toast(text: string): void {
    if (embedded()) showToast(text);
  },
};

/** Text from an unknown error, without trusting its shape. */
function describe(error: unknown): { detail: string; stack: string } {
  if (error instanceof Error) {
    return {
      detail: error.message.slice(0, 300),
      stack: (error.stack ?? '').slice(0, 400),
    };
  }
  return { detail: String(error).slice(0, 300), stack: '' };
}

/**
 * Sends what the page observes to the server log. Fire and forget: a failed
 * report must never get in the way of playing, and nothing here is stored.
 */
export function report(
  event: string,
  extra: Record<string, unknown> = {}
): void {
  const geometry = (): Record<string, unknown> => {
    const rect = (selector: string): string | null => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return `${Math.round(box.width)}x${Math.round(box.height)}`;
    };
    return {
      inner: `${window.innerWidth}x${window.innerHeight}`,
      outer: `${window.outerWidth}x${window.outerHeight}`,
      dpr: window.devicePixelRatio,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      splash: Boolean(
        document.querySelector('[data-testid="dp_splash-screen"]')
      ),
      game: Boolean(document.querySelector('[data-testid="dp_game-screen"]')),
      board: rect('[data-testid="dp_game-board"]'),
      stage: rect('[data-testid="dp_game-stage"]'),
      mirrors: document.querySelectorAll('[data-testid$="-toggle"]').length,
    };
  };
  const body = {
    event,
    userAgent: navigator.userAgent.slice(0, 120),
    screen: geometry(),
    ...extra,
  };
  fetch('/api/client-log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => undefined);
}

/** Logs script errors and failed network requests; call once when the page starts. */
export function watchPage(entry: 'splash' | 'game'): void {
  window.addEventListener('error', (event) => {
    const { detail, stack } = describe(event.error ?? event.message);
    void report('script-error', { entry, detail, stack });
  });
  window.addEventListener('unhandledrejection', (event) => {
    const { detail, stack } = describe(event.reason);
    void report('unhandled-rejection', { entry, detail, stack });
  });
}

/** Reports a request that threw or came back with an error status. */
export function reportRequest(
  path: string,
  error: unknown,
  status?: number
): void {
  const { detail, stack } = describe(error);
  void report('request-failed', { path, status, detail, stack });
}
