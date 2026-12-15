import type { SetOptions } from '@devvit/web/server';
import type { Store } from './deps.ts';

type Entry = { value: string; expiresAt: number };

/**
 * Redis stand-in for tests and the local preview. It implements exactly the
 * commands the game uses, including expiration and SETNX-style semantics, so
 * the production code paths run unchanged.
 *
 * ponytail: values live in a Map with no size limit and expiration is checked
 * lazily on read. Fine for a single process; use real Redis for anything else.
 */
export class MemoryStore implements Store {
  /** Seconds each key was last told to live for, so tests can assert retention. */
  readonly expirations = new Map<string, number>();
  readonly #strings = new Map<string, Entry>();
  readonly #hashes = new Map<
    string,
    { fields: Map<string, string>; expiresAt: number }
  >();

  async get(key: string): Promise<string | undefined> {
    const entry = this.#strings.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.#strings.delete(key);
      return undefined;
    }
    return entry.value;
  }

  async set(
    key: string,
    value: string,
    options: SetOptions = {}
  ): Promise<string> {
    const current = await this.get(key);
    if (
      (options.nx && current !== undefined) ||
      (options.xx && current === undefined)
    )
      return '';
    this.#strings.set(key, {
      value,
      expiresAt: options.expiration?.getTime() ?? Number.POSITIVE_INFINITY,
    });
    if (options.expiration)
      this.expirations.set(
        key,
        Math.round((options.expiration.getTime() - Date.now()) / 1000)
      );
    else this.expirations.delete(key);
    return 'OK';
  }

  async del(...keys: string[]): Promise<void> {
    for (const key of keys) {
      this.#strings.delete(key);
      this.#hashes.delete(key);
    }
  }

  async expire(key: string, seconds: number): Promise<void> {
    this.expirations.set(key, seconds);
    const expiresAt = Date.now() + seconds * 1000;
    const entry = this.#strings.get(key);
    if (entry) entry.expiresAt = expiresAt;
    const hash = this.#hashes.get(key);
    if (hash) hash.expiresAt = expiresAt;
  }

  #hash(key: string, create: boolean): Map<string, string> | undefined {
    const hash = this.#hashes.get(key);
    if (hash && hash.expiresAt <= Date.now()) {
      this.#hashes.delete(key);
      return undefined;
    }
    if (hash) return hash.fields;
    if (!create) return undefined;
    const fields = new Map<string, string>();
    this.#hashes.set(key, { fields, expiresAt: Number.POSITIVE_INFINITY });
    return fields;
  }

  async hGet(key: string, field: string): Promise<string | undefined> {
    return this.#hash(key, false)?.get(field);
  }

  async hGetAll(key: string): Promise<Record<string, string>> {
    return Object.fromEntries(this.#hash(key, false) ?? []);
  }

  async hSet(
    key: string,
    fieldValues: { readonly [field: string]: string }
  ): Promise<number> {
    const fields = this.#hash(key, true);
    if (!fields) return 0;
    let added = 0;
    for (const [field, value] of Object.entries(fieldValues)) {
      if (!fields.has(field)) added++;
      fields.set(field, value);
    }
    return added;
  }

  async hSetNX(key: string, field: string, value: string): Promise<number> {
    const fields = this.#hash(key, true);
    if (!fields || fields.has(field)) return 0;
    fields.set(field, value);
    return 1;
  }

  async hIncrBy(key: string, field: string, value: number): Promise<number> {
    const fields = this.#hash(key, true);
    if (!fields) return 0;
    const next = Number(fields.get(field) ?? 0) + value;
    fields.set(field, String(next));
    return next;
  }

  async hDel(key: string, fields: string[]): Promise<number> {
    const hash = this.#hash(key, false);
    if (!hash) return 0;
    let removed = 0;
    for (const field of fields) {
      if (hash.delete(field)) removed++;
    }
    return removed;
  }
}
