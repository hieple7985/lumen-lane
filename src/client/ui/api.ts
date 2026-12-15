import type {
  CompleteResponse,
  Run,
  Session,
  VoteResponse,
} from '../../shared/api.ts';
import type { District } from '../../shared/districts.ts';
import {
  isCompleteResponse,
  isSession,
  isVoteResponse,
} from '../../shared/guards.ts';
import { isRecord } from '../../shared/validate.ts';
import { reportRequest } from './platform.ts';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function request(path: string, init: RequestInit = {}): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    // A network failure (offline, blocked, wrong origin) is reported so it shows up in the server log.
    reportRequest(path, error);
    throw error;
  }
  const text = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = undefined;
  }
  if (!response.ok) {
    const message =
      isRecord(data) && typeof data.error === 'string'
        ? data.error
        : `request failed (${response.status})`;
    reportRequest(path, new Error(message), response.status);
    throw new Error(message);
  }
  return data;
}

function decode<T>(
  value: unknown,
  guard: (candidate: unknown) => candidate is T,
  what: string
): T {
  if (!guard(value)) {
    const keys = isRecord(value)
      ? Object.keys(value).slice(0, 12).join(',')
      : typeof value;
    reportRequest(
      `/api/${what}`,
      new Error(`unexpected ${what} shape: ${keys}`)
    );
    throw new Error(
      `the ${what} came back in a shape this build does not understand`
    );
  }
  return value;
}

const post = (path: string, body?: unknown): Promise<unknown> =>
  request(path, {
    method: 'POST',
    headers: JSON_HEADERS,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** Every call validates the response before the UI trusts it. */
export const api = {
  async session(): Promise<Session> {
    return decode(await request('/api/session'), isSession, 'session');
  },
  saveProgress(run: Run): Promise<void> {
    return request('/api/progress', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify(run),
    }).then(() => undefined);
  },
  async complete(run: Run): Promise<CompleteResponse> {
    return decode(
      await post('/api/complete', run),
      isCompleteResponse,
      'result'
    );
  },
  async vote(district: District): Promise<VoteResponse> {
    return decode(
      await post('/api/vote', { district }),
      isVoteResponse,
      'vote'
    );
  },
  share(): Promise<void> {
    return post('/api/share').then(() => undefined);
  },
  subscribe(): Promise<void> {
    return post('/api/subscribe').then(() => undefined);
  },
};
