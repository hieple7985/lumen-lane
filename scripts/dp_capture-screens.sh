#!/bin/bash
# Captures the delivery screenshots from the local preview, by playing tonight's
# board through real taps in a headless browser.
#
# Start the preview first, with a clean store, from 3_dev/dp_lumen_lane:
#   npm run build
#   PLAYER=alice CROWD=12 PORT=7474 npm run serve:local
# Then, in another terminal:
#   bash scripts/dp_capture-screens.sh <solution cell indices, in tap order>
# Tonight's solution is printed by:
#   node --experimental-strip-types --input-type=module -e "import {generate,difficultyForDate} from './src/shared/generate.ts'; import {solutionFlips} from './src/shared/engine.ts'; import {toUtcDate} from './src/shared/dates.ts'; const d=toUtcDate(new Date()); console.log([...(solutionFlips(generate('lumen-lane:'+d,difficultyForDate(d)).board)??[])])"
#
# Each capture prints the page's own numbers first, so a screenshot and the DOM
# can be compared. Every image then goes through screenshot-colours.py.
#
# Output: $CAPTURE_DIR (default: ./dp_capture). Needs: agent-browser, python3.
set -euo pipefail
[ $# -ge 1 ] || { echo "usage: $0 <solution cell indices, in tap order>" >&2; exit 2; }

APP="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${CAPTURE_DIR:-$PWD/dp_capture}"
PORT="${PORT:-7474}"
export AGENT_BROWSER_SESSION="${AGENT_BROWSER_SESSION:-$(agent-browser session id --scope worktree --prefix dpcap)}"
mkdir -p "$OUT"

ab() { agent-browser "$@" 2>&1 | tail -n 1; }

# The page's own numbers at the moment of a capture.
show() {
  printf '%s: ' "$1"
  agent-browser eval --stdin 2>&1 <<'JS' | tr -d '\n ' | cut -c1-520; echo
(() => {
  const q = (t) => document.querySelector(`[data-testid="${t}"]`);
  const text = (t) => (q(t) ? q(t).textContent.trim() : null);
  const town = q('dp_splash-town') || q('dp_game-town');
  return JSON.stringify({
    vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio,
    docW: document.documentElement.scrollWidth,
    h1: document.querySelectorAll('h1').length,
    turns: text('dp_game-turns'), par: text('dp_game-par'), lamps: text('dp_game-lamps'),
    intro: text('dp_game-intro'), result: !!q('dp_result-card'),
    headline: text('dp_result-headline'), share: text('dp_result-share-click'),
    splashState: text('dp_splash-state'), meta: text('dp_splash-meta'),
    play: text('dp_splash-play-click'),
    litWindows: town ? town.dataset.litWindows : null,
    totalWindows: town ? town.dataset.totalWindows : null
  });
})()
JS
}

# Screenshot, then the repository's colour check (rendered, no focus slab).
shot() {
  agent-browser screenshot ${2:-} "$OUT/$1.png" 2>&1 | tail -n 1 | sed 's#^#  #'
  python3 "$APP/scripts/screenshot-colours.py" --fail-on focus-blue,focus-black "$OUT/$1.png" 2>&1 \
    | awk '/png\)/{match($0,/\([^)]*\)/); printf "  %s", substr($0,RSTART,RLENGTH)} / px /{printf " %s=%s", $3, $1} END{print ""}'
}

# The tilt of each loose mirror as drawn (a "/" bar is at -45, a "\" at +45),
# with "(pressed)" on the mirrors that are turned away from their start.
tilts() {
  agent-browser eval --stdin 2>&1 <<'JS' | tr -d '\n ' | cut -c1-240; echo
(() => {
  const out = [];
  document.querySelectorAll('[data-testid^="dp_game-mirror-"][data-testid$="-toggle"]').forEach((mirror) => {
    const cell = mirror.dataset.testid.match(/mirror-(\d+)-toggle/)[1];
    const m = mirror.querySelector('.dp-mirror').getScreenCTM();
    out.push(cell + ':' + Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI) + (mirror.getAttribute('aria-pressed') === 'true' ? '(pressed)' : ''));
  });
  return 'drawn tilt ' + out.join(' ');
})()
JS
}

# 0. A night a guest solved on this device is kept in the browser's storage and
#    handed to the server when a signed-in player opens the game, so a run
#    would start on a solved night. Clear it, and refuse a night already solved.
ab open "http://localhost:$PORT/"
ab wait --text "keepers lit tonight"
agent-browser storage local clear >/dev/null 2>&1
ab open "http://localhost:$PORT/"
ab wait --text "keepers lit tonight"
if agent-browser eval "document.querySelector('[data-testid=\"dp_splash-play-click\"]').textContent" 2>/dev/null | grep -q "See my result"; then
  echo "this night is already solved for this player: restart the preview on a clean store" >&2
  exit 3
fi

# 1. Inline preview at the size Reddit served it at on desktop: town dark.
ab set viewport 700 512 2
sleep 0.4
show "splash-first 700x512"
shot dp_splash-inline-700x512-first

# 2. Phone, the expanded game, before the first tap.
ab set viewport 390 844 2
ab open "http://localhost:$PORT/game.html"
ab wait '[data-testid="dp_game-board"]'
sleep 0.6
show "phone-start"
tilts
shot dp_game-390x844-start --full

# 3. Play the solution tap by tap. The capture one tap before the last is the
#    "in play" state; after the last tap the result card appears.
n=0
for i in "$@"; do
  n=$((n + 1))
  ab click "[data-testid=\"dp_game-mirror-${i}-toggle\"]"
  sleep 1.1
  show "tap $n, cell $i"
  tilts
  shot "dp_game-390x844-tap-$n" --full
done
ab wait '[data-testid="dp_result-card"]'
sleep 1.5
show "phone-solved"
shot dp_game-390x844-solved --full

# 4. The result card on its own, share button untouched.
ab eval "document.querySelector('[data-testid=\"dp_result-card\"]').scrollIntoView({block:'center'})"
sleep 0.5
show "result-card"
shot dp_result-390-card

# 5. Share and district vote, as a signed-in player would.
ab eval "window.scrollTo(0,0)"
ab click '[data-testid="dp_result-share-click"]'
sleep 1.5
ab find first '[data-testid^="dp_result-vote-"][data-testid$="-click"]' click
sleep 1.5
show "phone-after-share-and-vote"
shot dp_game-390x844-solved-shared-voted --full

# 6. Wide screens: the result card beside the board.
ab set viewport 1280 800
ab open "http://localhost:$PORT/game.html"
ab wait '[data-testid="dp_result-card"]'
sleep 1
show "wide-solved 1280x800"
shot dp_game-1280x800-solved-two-column --full

# 7. The preview a returning player sees: the whole town lit.
ab set viewport 700 512 2
ab open "http://localhost:$PORT/"
ab wait --text "See my result"
sleep 0.4
show "splash-returned 700x512"
shot dp_splash-inline-700x512-returned

ab set viewport 390 700 2
ab open "http://localhost:$PORT/"
ab wait --text "See my result"
sleep 0.4
show "splash-returned 390x700"
shot dp_splash-390x700-returned

echo "page errors: $(agent-browser errors --json 2>&1 | head -c 400)"
agent-browser close 2>&1 | tail -n 1
ls -la "$OUT" | awk 'NR>1{print $5, $9}'
