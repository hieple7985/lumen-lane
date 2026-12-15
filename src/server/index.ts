import { serve } from '@hono/node-server';
import { telemetry } from '@devvit/analytics/server/reddit';
import { context, createServer, getServerPort } from '@devvit/web/server';
import { createApp } from './app.ts';
import { deps } from './core/production.ts';

// The routes live in app.ts; this file only adds the Devvit runtime.
serve({
  fetch: createApp({ deps, current: () => context, telemetry }).fetch,
  createServer,
  port: getServerPort(),
});
