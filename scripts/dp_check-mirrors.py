#!/usr/bin/env python3
"""Does a loose mirror turn when the player taps it?

The first build sent to Reddit drew every mirror at its starting tilt for the
whole night: the beam obeyed the taps, the sprite did not. Nothing caught it,
because every check looked at the beam and the lamps. This one looks at the
sprite, through a real browser:

  * every loose mirror: one tap turns it by 90 degrees and flips aria-pressed;
    mirrors that were not tapped keep their tilt
  * at every mirror the beam crosses, the drawn tilt is the one that reflects
    the beam the way it goes on the page
  * keyboard: Tab reaches a loose mirror, Enter turns it, the focus ring stays
    lit, and the browser draws no outline of its own (that was the slab bug)

    python3 scripts/dp_check-mirrors.py            # port 7474
    python3 scripts/dp_check-mirrors.py 8080

Start the preview first, from 3_dev/dp_lumen_lane:
    npm run build && PORT=7474 npm run serve:local
Needs: agent-browser. Exits 1 on any failure.
"""
import json
import os
import subprocess
import sys
import time

PORT = sys.argv[1] if len(sys.argv) > 1 else '7474'
URL = f'http://localhost:{PORT}/game.html'
SESSION = f'dpmirror-check-{os.getpid()}'
# A "/" bar is drawn at -45 degrees, a "\\" bar at +45.
SLASH_TILT, BACK_TILT = -45, 45
problems: list[str] = []

TILTS = r'''
(() => {
  const out = {};
  document.querySelectorAll('[data-testid^="dp_game-mirror-"][data-testid$="-toggle"]').forEach((mirror) => {
    const cell = mirror.dataset.testid.match(/mirror-(\d+)-toggle/)[1];
    const m = mirror.querySelector('.dp-mirror').getScreenCTM();
    out[cell] = {
      tilt: Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI),
      pressed: mirror.getAttribute('aria-pressed'),
    };
  });
  return JSON.stringify(out);
})()
'''

AGREEMENT = r'''
(() => {
  const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const SLASH = [1, 0, 3, 2], BACK = [3, 2, 1, 0];
  const round = (n) => Math.round(n * 1000) / 1000;
  const tilt = {}, fixed = {};
  document.querySelectorAll('[data-testid^="dp_game-mirror-"]').forEach((mirror) => {
    const [, cell, kind] = mirror.dataset.testid.match(/mirror-(\d+)-(\w+)/);
    const m = mirror.querySelector('.dp-mirror').getScreenCTM();
    tilt[cell] = Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI);
    if (kind === 'fixed') fixed[cell] = true;
  });
  const points = document.querySelector('[data-testid="dp_game-beam"]').getAttribute('points')
    .trim().split(/\s+/).map((p) => p.split(',').map(Number));
  const grid = document.querySelector('[data-testid="dp_game-board"]').viewBox.baseVal.width - 1.5;
  const indexOf = ([x, y]) => Math.round(y - 0.5) * grid + Math.round(x - 0.5);
  const crossed = [], wrong = [];
  for (let i = 1; i < points.length - 1; i++) {
    const cell = indexOf(points[i]);
    if (fixed[cell] || tilt[cell] === undefined) continue;
    const dir = (a, b) => DIRS.findIndex(([dx, dy]) => round(b[0] - a[0]) === dx && round(b[1] - a[1]) === dy);
    const came = dir(points[i - 1], points[i]), left = dir(points[i], points[i + 1]);
    if (came < 0 || left < 0 || came === left) continue;
    crossed.push(Number(cell));
    const isSlash = tilt[cell] === -45;
    if ((SLASH[came] === left) !== isSlash || (BACK[came] === left) === isSlash) wrong.push(Number(cell));
  }
  return JSON.stringify({ crossed, wrong });
})()
'''

FOCUSED = r'''
(() => {
  const a = document.activeElement;
  const bar = a && a.querySelector ? a.querySelector('.dp-mirror') : null;
  const ring = a && a.querySelector ? a.querySelector('.dp-focus-ring') : null;
  const m = bar ? bar.getScreenCTM() : null;
  return JSON.stringify({
    id: a?.dataset?.testid ?? null,
    visible: a?.matches?.(':focus-visible') ?? null,
    ring: ring ? getComputedStyle(ring).opacity : null,
    outline: a ? getComputedStyle(a).outlineStyle : null,
    tilt: m ? Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI) : null,
  });
})()
'''


def browser(*args: str, stdin: str | None = None) -> str:
    """Runs one agent-browser command in this check's own session."""
    result = subprocess.run(
        ['agent-browser', '--session', SESSION, *args],
        input=stdin, capture_output=True, text=True, timeout=120,
    )
    return result.stdout.strip()


def evaluate(script: str) -> dict:
    result = subprocess.run(
        ['agent-browser', '--session', SESSION, 'eval', '--stdin'],
        input=script, capture_output=True, text=True, timeout=120,
    )
    raw = result.stdout.strip()
    try:
        return json.loads(json.loads(raw))
    except (ValueError, TypeError):
        first = (result.stderr or result.stdout).strip().splitlines()
        raise SystemExit(f'could not read the page (agent-browser exit {result.returncode}): '
                         f'{first[-1][:200] if first else "no output"!r}')


def tap(cell: str) -> None:
    browser('scrollintoview', f'[data-testid="dp_game-mirror-{cell}-toggle"]')
    browser('click', f'[data-testid="dp_game-mirror-{cell}-toggle"]')
    time.sleep(1.0)


def open_game() -> None:
    browser('open', URL)
    browser('wait', '[data-testid="dp_game-board"]')
    time.sleep(0.8)


def main() -> int:
    browser('set', 'viewport', '390', '844', '2')
    open_game()
    # A guest's saved progress would start the night halfway through.
    browser('storage', 'local', 'clear')
    open_game()
    start = evaluate(TILTS)
    solved = browser('eval', "!!document.querySelector('[data-testid=\"dp_result-card\"]')")
    if solved == 'true':
        # A signed-in player's solved night lives on the server, so clearing this
        # device's storage does not help. Say why and stop: nothing below can run.
        print('FAIL: this night is already solved for this player, so the board is locked.')
        print('      Start the preview without PLAYER (a guest) and run this again.')
        print('RESULT: PROBLEMS FOUND')
        return 1
    print(f'start: {len(start)} loose mirrors, ' + ' '.join(f'{c}:{v["tilt"]:+d}' for c, v in sorted(start.items(), key=lambda kv: int(kv[0]))))

    # Keyboard first, while the night is certainly not solved: a solved board
    # locks, and Enter on it does nothing by design. Tab from the sound toggle
    # lands on the first loose mirror.
    browser('scrollintoview', '[data-testid="dp_game-sound-toggle"]')
    browser('focus', '[data-testid="dp_game-sound-toggle"]')
    browser('press', 'Tab')
    time.sleep(0.4)
    focus = evaluate(FOCUSED)
    print(f'keyboard: Tab landed on {focus["id"]}, focus ring opacity {focus["ring"]}, browser outline {focus["outline"]}')
    if not (focus['id'] or '').startswith('dp_game-mirror-'):
        problems.append(f'Tab did not land on a loose mirror (it landed on {focus["id"]!r})')
    else:
        if focus['visible'] is not True or focus['ring'] != '1':
            problems.append('the focus ring is not lit on the focused mirror')
        if focus['outline'] != 'none':
            problems.append(f'the browser draws its own focus outline on a mirror ({focus["outline"]}): that is the slab bug')
        browser('press', 'Enter')
        time.sleep(1.0)
        after = evaluate(FOCUSED)
        turned = BACK_TILT if focus['tilt'] == SLASH_TILT else SLASH_TILT
        print(f'keyboard: Enter on {after["id"]}: tilt {focus["tilt"]:+d} -> {after["tilt"]:+d}, focus ring opacity {after["ring"]}')
        if after['id'] != focus['id'] or after['tilt'] != turned:
            problems.append(f'Enter did not turn the focused mirror (tilt {after["tilt"]:+d}, focus on {after["id"]})')
        if after['ring'] != '1':
            problems.append(f'the focus ring went dark on the turned mirror (opacity {after["ring"]})')
        # Turn it back with Space, so the taps below start from the night's own layout.
        browser('press', 'Space')
        time.sleep(1.0)
        back = evaluate(FOCUSED)
        if back['tilt'] != focus['tilt']:
            problems.append(f'Space did not turn the focused mirror back (tilt {back["tilt"]:+d})')
        start = evaluate(TILTS)

    expected = {cell: dict(value) for cell, value in start.items()}
    for cell in sorted(expected, key=int):
        tap(cell)
        state = evaluate(TILTS)
        crossed = evaluate(AGREEMENT)
        was, now = expected[cell], state[cell]
        print(f'tap {cell}: tilt {was["tilt"]:+d} -> {now["tilt"]:+d}, aria-pressed {was["pressed"]} -> {now["pressed"]}; '
              f'the beam crosses {len(crossed["crossed"])} loose mirror(s), wrong tilt at {crossed["wrong"] or "none"}')
        turned = BACK_TILT if was['tilt'] == SLASH_TILT else SLASH_TILT
        if now['tilt'] != turned:
            problems.append(f'mirror {cell} did not turn when tapped (still {now["tilt"]:+d})')
        if now['pressed'] == was['pressed']:
            problems.append(f'mirror {cell} kept aria-pressed={now["pressed"]} after a tap')
        for other, value in expected.items():
            if other != cell and state[other]['tilt'] != value['tilt']:
                problems.append(f'mirror {other} changed although it was not tapped ({state[other]["tilt"]:+d})')
        if crossed['wrong']:
            problems.append(f'the sprite and the beam disagree at cell(s) {crossed["wrong"]}')
        expected[cell]['tilt'], expected[cell]['pressed'] = now['tilt'], now['pressed']
        # A night can be solved half-way: the board then locks, which ends this part.
        if browser('eval', "!!document.querySelector('[data-testid=\"dp_result-card\"]')") == 'true':
            print('the night is solved; the remaining mirrors are not tested by tap')
            break

    errors = json.loads(browser('errors', '--json') or '{}').get('data', {}).get('errors')
    if errors:
        problems.append(f'page errors: {errors}')

    if problems:
        for problem in problems:
            print('FAIL:', problem)
        print('RESULT: PROBLEMS FOUND')
        return 1
    print('OK: every loose mirror turns when tapped, the sprites agree with the beam, the keyboard works')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    finally:
        # Close this check's own session, whatever happened.
        subprocess.run(['agent-browser', '--session', SESSION, 'close'], capture_output=True, timeout=60)
