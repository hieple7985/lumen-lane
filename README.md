# Lumen Lane

A daily puzzle for Reddit communities, built with [Devvit Web](https://developers.reddit.com/docs/capabilities/devvit-web/devvit_web_overview).

**Play it:** [r/dp_lumen_lane_dev](https://www.reddit.com/r/dp_lumen_lane_dev/) · [the app on Reddit](https://developers.reddit.com/apps/dp-lumen-lane)

## What it is

Every night a small town goes dark. One lantern sends a beam of light across the
town map. Some mirrors are loose: tap one and it turns, and the beam with it.
Lead the beam through every lamp and the town lights up: windows come on one by
one across the skyline as you work.

- **One night, one board, for everyone.** Each UTC day has its own board, and
  every subreddit gets the same one. Boards grow from Monday to the weekend
  (5 by 5 up to 7 by 7).
- **Par.** The fewest turns that can light the whole town is shown on every
  board. It is worked out by the game itself, so it is correct even when you
  are the only person playing.
- **Sparks.** Solve the night at par, without a restart or a hint, for three
  sparks. Finish within three turns of par for two. Anything else, or any night
  that used a hint, earns one.
- **Hints and restarts.** A hint marks one mirror you should turn next. You can
  never get stuck and you can never lose.
- **Streak.** Solve a night on consecutive days to build a streak. Miss a day
  and the streak starts over; old nights can be played later but do not repair it.
- **The community.** The result card shows how many turns other players needed
  tonight. You can post your own result to the night's thread as a reply to the
  pinned prompt, and vote for which district gets lit tomorrow (the Harbor, Old
  Town or the Observatory).
- **New here?** You can play without signing in. Your result is kept on the
  device and saved to your account the first time you sign in.

A night takes one to two minutes.

## How a night runs

1. A scheduled task publishes the night's post shortly after 00:05 UTC and pins
   a short prompt comment under it.
2. The post shows a small preview in the feed with a Play button. Tapping it
   opens the full game.
3. When the town is lit, the result card appears: turns against par, sparks,
   streak, the community chart, a share button and tomorrow's district vote.

## Who it is for

Any subreddit that enjoys a short daily puzzle. Moderators can rename the town
in the app settings, so the post reads "Night 12 in Saltmere" rather than a
generic name.

## Running the project

You need Node.js 24.18 or newer.

```bash
npm install
npm run test:types   # type-check client, server, shared code, tests and scripts
npm run lint
npm run test:unit    # engine and server rules, with Node's built-in test runner
npm run build        # dist/client and dist/server/index.cjs
```

### Trying it without Reddit

```bash
npm run build
npm run serve:local
```

Then open <http://localhost:7474>. This serves the built game with the real
server code on an in-memory store, so the whole game can be played in a normal
browser. `/` is the feed preview and `/game.html` is the full game.

Optional variables:

| Variable   | Effect                                                                              |
| ---------- | ----------------------------------------------------------------------------------- |
| `PLAYER`   | Sign in as that player, for example `PLAYER=alice`. Default: guest.                 |
| `CROWD`    | Seed other players' results, for example `CROWD=12`.                                |
| `PORT`     | Port to listen on. Default: `7474`.                                                 |
| `TOWN`     | The town name. Default: `Saltmere`.                                                 |
| `SOLVED=1` | Start with tonight's night already solved for `PLAYER`.                             |
| `DATE`     | Open another night, for example `DATE=2026-11-16` (a Monday board). Default: today. |

`/local/journeys` lists the telemetry events the page has sent, which is handy
for checking the analytics wiring.

### On Reddit

```bash
npx devvit whoami     # shows the signed-in Reddit user; run `npm run login` if it shows none
npm run deploy        # first run: registers the app and creates the playtest subreddit
npm run dev           # installs the current build there and streams logs
```

The app has to be registered with Reddit before anything else, and `npm run deploy`
is what does it. Its first run opens Reddit's app-creation page in your browser, where
you name the app (the project already exists, so no template is used). It then uploads
a first private version, and Reddit creates the playtest subreddit. Until that has
happened once, `npm run dev` stops with "Your app doesn't exist yet".

`npm run dev` installs a playtest version on that subreddit, prints its URL and
re-uploads whenever a file changes. Open the URL and press Play. Later runs of
`npm run deploy` upload the next private version. Do not run `npm run launch`
(publishing) until the app is meant to be public.

## Configuration

Everything lives in `devvit.json`.

| Setting             | Where                             | Notes                                                                                         |
| ------------------- | --------------------------------- | --------------------------------------------------------------------------------------------- |
| Night post schedule | `scheduler.tasks.night-post.cron` | `5 0 * * *`, a few minutes after the UTC day changes.                                         |
| Moderator menu      | `menu.items`                      | "Open tonight's Lumen Lane post": creates the post if the scheduler missed it, then opens it. |
| Town name           | `settings.subreddit.townName`     | Editable per subreddit by its moderators. Default `Lantern Hill`.                             |
| Permissions         | `permissions`                     | Redis, Journeys, and two user actions: submitting a comment and subscribing.                  |

The app only posts as a player when the player presses **Post my result to the
thread**, and only as a reply to the pinned prompt. Subscribing is a separate
button and is never required.

## How the pieces fit

```
src/
  client/            the web view shown inside Reddit (React)
    splash.html      feed preview: name, night, streak, one Play button
    game.html        the full game
  server/            runs on Reddit's servers (Hono)
    app.ts          puts the routes together; the entry point, the preview and the tests all use it
    core/            game rules: nights, results, streaks, votes, sharing, posts
    routes/          /api for the web view, /internal for Reddit, /api/telemetry
  shared/            used by both
    engine.ts        beam tracing, par, hints: pure rules
    generate.ts      turns a date into a night
    serialize.ts     one character per cell, for storage and transport
scripts/
  serve-local.ts     the no-Reddit preview described above
  screenshot-colours.py  counts key colours in a screenshot, for visual checks
```

The browser is never trusted with the result. It sends the list of mirrors it
turned, and the server replays that list on the night's board, checks that every
lamp is lit, and computes the turns, sparks and streak itself. Only the first
valid result of a night is kept.

Records tied to a player (results, votes, saved progress, share markers) are
set to expire after 30 days, following Reddit's advice for stored user data. A
stored result holds the account id, the night and a few numbers, never a
username. Boards and post indexes, which hold no player data, expire after 400
days. A player's streak is a list of solved dates with no name attached, and is
kept for as long as the player keeps playing.

A **Report a problem** link at the bottom of the game opens a message to the
moderators of the subreddit.

## Testing

```bash
npm run test:unit
```

The tests cover the puzzle engine across 730 consecutive nights (every night
starts dark, is solvable at its par, and its lamps are numbered along the
route), and the server rules with an in-memory store: result verification,
streaks, one vote per day, one share per night, a single post per night even
when the scheduler and a moderator race, data expiry, and the telemetry
transport.

## Submission

Built for [Reddit's Game of the Day Hackathon](https://redditgameofday2026.devpost.com/) (winter 2026).

- **Version 1.0.0** is the entry. It was uploaded on Dec 8, 2026, before the deadline.
- **Version 1.0.1** carries one fix. On 1.0.0, tapping a loose mirror turned the beam but not
  the mirror itself: the board was drawn from the night's starting layout, while the beam was
  computed from the player's taps. It is a four-line change in `src/client/ui/Board.tsx` and
  `src/client/game.tsx`, with no change to rules, boards or scores. It was uploaded on Dec 9,
  after the judging period had begun, and it is the build on the demo subreddit.
- `scripts/dp_check-mirrors.py` is the check for that fault. It drives the built game in a
  browser and exits 1 if a tapped mirror does not turn. On the 1.0.0 code it reports 12
  problems; on this code it passes.

This repository holds the game's source only. The research notes, the test matrix and the
delivery records that went with the submission are kept in a separate, private repository.
