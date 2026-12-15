/**
 * Local preview: the real client build served by the real server composition
 * (createApp), backed
 * by an in-memory store and a scripted stand-in for Reddit. Nothing here talks
 * to Reddit, so the whole game can be played and tested in a plain browser.
 *
 *   npm run build && npm run serve:local   ->  http://localhost:7474
 *
 * Optional: PORT=8080, PLAYER=alice (start signed in as that player),
 * SOLVED=1 (seed a solved result), CROWD=12 (seed other players' results),
 * DATE=2026-11-16 (open that night instead of tonight; the board of that weekday).
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, normalize } from 'node:path';
import { serve } from '@hono/node-server';
import { MemoryStore } from '../src/server/core/memoryStore.ts';
import { complete, vote } from '../src/server/core/actions.ts';
import type { Deps, RedditGateway, Viewer } from '../src/server/core/deps.ts';
import { keys } from '../src/server/core/keys.ts';
import { ensureNightPost } from '../src/server/core/post.ts';
import { createApp } from '../src/server/app.ts';
import type { TelemetrySender } from '../src/server/routes/telemetry.ts';
import { rotatable, solutionFlips } from '../src/shared/engine.ts';
import { difficultyForDate, generate } from '../src/shared/generate.ts';
import type { TelemetryJourneyEventResponse } from '@devvit/analytics/shared/reddit';
import { toUtcDate } from '../src/shared/dates.ts';

const PORT = Number(process.env.PORT ?? 7474);
const CLIENT = new URL('../dist/client/', import.meta.url);
const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function env(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value === '' ? undefined : value;
}

/** The post a local "visit" happens on. Tonight's post is created on demand.
 *  DATE=2026-11-16 opens another night instead, to try a Monday board or a weekend one. */
const today = env('DATE') ?? toUtcDate(new Date());
const log: string[] = [];
let counter = 0;

const scripted: RedditGateway = {
  async submitNightPost({ title }) {
    log.push(`submitNightPost: ${title}`);
    return { id: `t3_night${String(++counter)}` };
  },
  async pinPrompt(postId) {
    log.push(`pinPrompt: under ${postId}`);
    return { id: `t1_prompt${String(++counter)}` };
  },
  async replyAsUser(parentId, text) {
    log.push(`replyAsUser: under ${parentId}\n${text}`);
    return { id: `t1_reply${String(++counter)}` };
  },
  async subscribeCurrentUser() {
    log.push('subscribeCurrentUser');
  },
  async postDate() {
    return today;
  },
};

const deps: Deps = {
  store: new MemoryStore(),
  reddit: scripted,
  townName: async () => env('TOWN') ?? 'Saltmere',
};

// A post for tonight exists from the start, so the preview mirrors a real subreddit.
const post = await ensureNightPost(deps, today);
if ('error' in post)
  throw new Error(
    `local preview could not create tonight's post: ${post.error}`
  );
const postId = post.postId;
const date = today;

const viewer = (): Viewer => {
  const user = env('PLAYER');
  return {
    userId: user ? `t2_${user}` : undefined,
    username: user,
    snoovatar: undefined,
    postId,
    subredditName: env('SUBREDDIT') ?? 'lumenlane_dev',
    postData: { date },
  };
};

/** Seeds other players so community numbers and the turn chart have something to show. */
async function seed(): Promise<void> {
  const crowd = Number(env('CROWD') ?? 0);
  const { board } = generate(`lumen-lane:${date}`, difficultyForDate(date));
  const solution = solutionFlips(board) ?? [];
  // Toggling the same loose mirror twice leaves a solved board solved, so this pads the turn count.
  const filler = rotatable(board)[0] ?? 0;
  for (let i = 0; i < crowd; i++) {
    const name = `keeper${i + 1}`;
    const pad = i % 4; // 0 = par, 1..3 = one to three turns over
    const moves = [...solution];
    for (let k = 0; k < pad; k++) moves.push(filler, filler);
    const who: Viewer = { ...viewer(), userId: `t2_${name}`, username: name };
    await complete(deps, who, { date, moves, resets: 0, hints: 0 });
    if (i % 3 === 0)
      await vote(deps, who, {
        district: i % 2 === 0 ? 'oldtown' : 'observatory',
      });
  }
  if (env('SOLVED') === '1') {
    const who = viewer();
    if (who.userId) {
      await complete(deps, who, { date, moves: solution, resets: 0, hints: 0 });
    }
  }
}

// The real Journeys transport, fronted by a scripted platform that records what the client sends.
const ACCEPTED: TelemetryJourneyEventResponse = {
  receipt: { status: 'JOURNEY_RECEIPT_VALID', message: 'local preview' },
};
const journeysSeen: string[] = [];
const scriptedPlatform: TelemetrySender = {
  async startJourney() {
    journeysSeen.push('start');
    return { journeyId: 'local-journey', ...ACCEPTED };
  },
  async appReady() {
    journeysSeen.push('app-ready');
    return ACCEPTED;
  },
  async journeyProgress() {
    journeysSeen.push('progress');
    return ACCEPTED;
  },
  async journeyInteraction(request) {
    journeysSeen.push(`interaction:${request.action}`);
    return ACCEPTED;
  },
  async endJourney(request) {
    journeysSeen.push(
      `end:complete=${String(request.complete)}:score=${String(request.game?.score)}`
    );
    return ACCEPTED;
  },
};
// Exactly the composition that runs on Reddit, on an in-memory store.
const app = createApp({ deps, current: viewer, telemetry: scriptedPlatform });
app.get('/local/journeys', (c) => c.json({ journeys: journeysSeen }));

app.get('*', async (c, next) => {
  await next();
  const url = new URL(c.req.url);
  const requested = url.pathname === '/' ? '/splash.html' : url.pathname;
  const file = normalize(decodeURIComponent(requested)).replace(
    /^(\.\.[/\\])+/,
    ''
  );
  const target = new URL(`.${file}`, CLIENT);
  if (!existsSync(target) || !target.pathname.startsWith(CLIENT.pathname))
    return c.text('Not found', 404);
  return c.body(await readFile(target), 200, {
    'Content-Type':
      MIME[extname(target.pathname)] ?? 'application/octet-stream',
  });
});

await seed();
serve({ fetch: app.fetch, port: PORT, overrideGlobalObjects: false });
console.log(`Lumen Lane local preview on http://localhost:${PORT}`);
console.log(`  signed in as: ${env('PLAYER') ?? 'nobody (logged out)'}`);
console.log(
  `  scripted Reddit calls so far:\n${log.map((line) => `    ${line}`).join('\n')}`
);
console.log(
  `  results stored for tonight: ${Object.keys(await deps.store.hGetAll(keys.results(date))).length}`
);
