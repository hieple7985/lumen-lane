You are working on a Devvit web application that is executed on Reddit.com.

## What this app is

Lumen Lane (Reddit app slug `dp-lumen-lane`) is a nightly light puzzle: one lantern sends a
beam across a town map, a handful of mirrors turn it, and every lamp has to be lit. Players
tap loose mirrors until the whole town is lit. One board per UTC day, identical for every
subreddit, with a "par" (the fewest taps possible) to beat. There is no fail state.

Project prefix is `dp_`: it must appear on every identifier this app creates (Redis keys,
test ids, storage keys). Interactive elements use `dp_<screen>-<element>-<action>`; things that
are only read in a test use `dp_<screen>-<element>`; Redis keys use `dp_<group>:...`; a value
kept in the browser uses `dp_lumen_lane:<post>:<kind>`.

## Tech Stack

- **Frontend**: React 19, Tailwind CSS 4, Vite. Runs inside an iframe on reddit.com.
- **Backend**: Node.js 24 serverless environment (Devvit), Hono, Redis via `@devvit/web/server`.
- **Communication**: plain `fetch()` to `/api/*` endpoints; request and response shapes live in `src/shared`.
- **Tests**: Node's built-in runner (`node:test`), no test framework.

## Layout & Architecture

- `/src/server`: **Backend Code**. This runs in a secure, serverless environment.
  - `index.ts`: the entry point. It only hands `createApp` to the Devvit runtime, with real Redis and the real Reddit API.
  - `app.ts`: `createApp`, the one place the routes are mounted. The entry point, the local preview and the route tests all use it, so a mounting mistake is caught before it reaches Reddit. Add new routes here.
  - `core/`: the game's decisions. Every function takes a store, a Reddit gateway and the request's viewer, so the same code runs on Redis in production and on an in-memory store in tests.
  - `core/testKit.ts`: scripted Reddit and request contexts for tests (only test files import it).
  - `routes/`: `/api` for the web view, `/internal` for Reddit's scheduler, triggers and menu, `/api/telemetry` for Journeys.
- `/src/client`: **Frontend Code**. This is executed inside an iFrame on reddit.com
  - To add an entrypoint, create an HTML file and add it to the mapping inside `devvit.json`.
  - Entrypoints: `splash.html` (inline view shown in the feed; keep it fast) and `game.html` (expanded view).
  - `ui/useNight.ts`: all the state of one night. `ui/platform.ts`: the Devvit client effects, each with a fallback for the local preview.
- `/src/shared`: **Shared Code** safe to import from both environments. Pure functions only.
  - `engine.ts`: rules (beam tracing, par, hints, grading). `generate.ts`: a date becomes a night. `serialize.ts`: one character per cell.
  - `guards.ts`: type guards for every shape that crosses a boundary. The client validates every server response with them.
- `/scripts`: `serve-local.ts` (the no-Reddit preview) and `screenshot-colours.py` (visual checks).
- `*.test.ts`: sits next to the module it covers and is run with `npm run test:unit`.

## Rules

- Import relative modules with explicit `.ts` / `.tsx` extensions: Node's type stripping needs them to run the tests.
- `engine.ts` must not import from `generate.ts` or `serialize.ts`. Callers import generation and the wire format from their own modules.
- The server is bundled to a single CommonJS file: no `fs`, no native packages, no streaming or websockets.
- The client is untrusted. The server replays every list of taps and decides results; never trust a score the client sends.
- Nothing that identifies a player beyond the account id is stored: no usernames in Redis.
- Every interactive element carries `data-testid="dp_<screen>-<element>-<action>"`. Things you only read in a test (counters, the card itself) use `dp_<screen>-<element>`.
- Prefer type aliases over interfaces, named exports over default exports, and never cast TypeScript types.
- Run Prettier before committing (`npm run prettier`); CI checks formatting.

## Frontend

- Instead of `window.location` or `window.assign`, use `navigateTo` from `@devvit/web/client` (through `ui/platform.ts`).
- `window.alert` is unavailable: use `showToast` or `showForm` from `@devvit/web/client`.
- Inline script tags inside HTML files are not allowed: use a separate script file.
- The inline view must only respond to taps: no scroll traps, no blocked swipe gestures.
- The mirrors are SVG groups. Never put a CSS `outline` on them: the browser draws it in SVG coordinates and it becomes a slab across the board. Focus is shown by `.dp-focus-ring` inside the SVG.
- Do not call a setState that fires telemetry after a journey has ended: a progress event after `Journey.End` starts a stray journey.

## Commands

- `npm run test:types`: type-check client, server, shared, tests and scripts (`tsc --build`)
- `npm run lint`: ESLint over `src/**` and `scripts/**`
- `npm run test:unit`: `node:test` over `src/**/*.test.ts`
- `npm run build`: Vite build to `dist/client` + `dist/server/index.cjs`
- `npm run prettier`: format everything (`node_modules/.bin/prettier --check .` to check only)
- `npm run serve:local`: play the built app in a browser with no Reddit (see README for `PLAYER`, `CROWD`, `PORT`)
- `npm run deploy`: checks, then a private upload. The first run also registers the app with Reddit: it opens the app-creation page in the browser and takes the name from there (no template is used). Do not run `npm run launch` before the app is meant to be public.
- `npm run dev`: `devvit playtest`. It only works after the first `deploy` has registered the app; until then the CLI answers "Your app doesn't exist yet". Installs the current build on the playtest subreddit and streams logs.

## Checking a UI change without seeing it

An agent cannot look at screenshots. Take them anyway, from the final build, and check them:

1. Measure the page with `agent-browser eval` (overflow, button heights, `:focus-visible`, text).
2. Run `python3 scripts/screenshot-colours.py --fail-on focus-blue,focus-black <png>` on each screenshot.
3. Run `agent-browser a11y --tags wcag2a,wcag2aa` and require 0 violations.

Print the page state at the moment of each capture, and do not silence the output of the tools you use for checks.

## Global Rules

- Code that references blocks or `@devvit/public-api` is legacy. Do NOT use it; this project is Devvit Web only.
- Whenever you add an endpoint for a menu item, trigger or scheduled task, register it in `devvit.json`.
- Do not use Reddit trademarks or brand assets, and do not clone an existing game's name, art or layout.
- A player's result is only ever posted to Reddit as the player's own reply to the pinned prompt, after an explicit tap.

Docs: https://developers.reddit.com/docs/llms.txt.
