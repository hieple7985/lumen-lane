import { redis, settings } from '@devvit/web/server';
import type { Deps } from './deps.ts';
import { redditGateway } from './redditGateway.ts';

const DEFAULT_TOWN = 'Lantern Hill';

/** Production wiring: Redis for state, the Reddit API, the moderator's town name. */
export const deps: Deps = {
  store: redis,
  reddit: redditGateway,
  async townName() {
    const name = await settings.get<string>('townName');
    return name?.trim() || DEFAULT_TOWN;
  },
};
