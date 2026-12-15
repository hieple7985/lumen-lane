#!/usr/bin/env python3
"""Checks a composed feature image before it is used.

    python3 scripts/dp_measure-captions.py <capture dir> <dir with dp_feature-*.png> ...

The capture dir is the output of dp_capture-screens.sh that the images were
composed from. It reports:

  * the screenshot frame, found by its own border colour. It must be a closed
    rectangle at least 24 px from the top and bottom of the canvas.
  * frame content: the pixels inside the frame are compared with the capture
    they should come from, scaled to the same size. At least 90% must match
    within a small tolerance. This is what catches a frame that is empty or
    painted over: an image can have perfect captions around an empty box.
  * each caption: the WCAG contrast of the caption colour against the
    brightest ground on the same rows, to the right of the line and left of
    the frame. There no anti-aliased glyph edge can reach, so the sample is
    the real ground the line sits on.
  * stray text: a band of rows, left of the frame and outside every caption
    box, in which bright pixels spread across many columns. Text is the one
    bright thing that spreads sideways; the moon and the stars do not.
  * the town band: the first row at which lit windows appear. It must be
    below the lowest caption, and the band must hold a real number of them.

Caption positions and crops are read from dp_compose-feature-images.py, so
they cannot drift from what is drawn. Exits 1 on any failure. Needs Pillow.
"""
import importlib.util
import sys
from pathlib import Path

from PIL import Image, ImageChops

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('compose', HERE / 'dp_compose-feature-images.py')
compose = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(compose)
FONT, CREAM, MIST = compose.FONT, compose.CREAM, compose.MIST

# Which capture each frame should hold, and how the compose script prepares it.
def expected_frame(captures: Path, kind: str) -> Image.Image:
    if kind == 'cover':
        return compose.board_only(captures / 'dp_game-390x844-tap-2.png', 540)
    _title, _lines, shot, is_board = compose.COLLAGES[kind]
    whole = Image.open(captures / shot).convert('RGB')
    if is_board:
        return compose.board_only(captures / shot, 430)
    width = min(430, round(whole.width * 780 / whole.height))
    return compose.fit(whole, width)

MIN_CONTRAST = 4.5  # WCAG AA for normal text
MIN_MATCH = 0.90  # share of frame pixels that must agree with the capture
TOLERANCE = 24  # per channel, for resampling and PNG optimisation
STRAY = 0.30  # relative luminance above which a pixel counts as bright


def linear(c: float) -> float:
    c /= 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rel(p) -> float:
    return 0.2126 * linear(p[0]) + 0.7152 * linear(p[1]) + 0.0722 * linear(p[2])


def contrast(a, b) -> float:
    la, lb = sorted((rel(a), rel(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def layouts() -> dict[str, list[tuple[tuple, int, int, int, int, str]]]:
    collages = {}
    for name, (title, lines, _shot, _board) in compose.COLLAGES.items():
        collages[name] = [(CREAM, 84, compose.HEAVY, 90, 230, title)] + [
            (MIST, 29, compose.MEDIUM, 90, 354 + i * 44, text) for i, text in enumerate(lines)
        ]
    return {'cover': compose.COVER, **collages}


def frame_of(image: Image.Image) -> tuple[int, int, int, int] | None:
    """Finds the screenshot frame by its own border colour, not by a declared position.

    Returns (left, top, right, bottom) of the border's outer edge, or None when
    the border is not a closed rectangle. A frame cut off at the top or bottom
    of the canvas has no top or bottom edge, so it is reported as missing.
    """
    width, height = image.size
    def is_edge(x: int, y: int) -> bool:
        return image.getpixel((x, y)) == compose.EDGE
    tops = [y for y in (0, 1, 2, height - 3, height - 2, height - 1) if any(is_edge(x, y) for x in range(900, width))]
    if tops:
        return None  # the border reaches an outer row: the frame touches the edge of the canvas
    top = next(y for y in range(height) if any(is_edge(x, y) for x in range(900, width)))
    bottom = next(y for y in range(height - 1, -1, -1) if any(is_edge(x, y) for x in range(900, width)))
    left = next(x for x in range(width) if is_edge(x, (top + bottom) // 2))
    right = next(x for x in range(width - 1, -1, -1) if is_edge(x, (top + bottom) // 2))
    return left, top, right, bottom


if len(sys.argv) < 3:
    raise SystemExit('usage: dp_measure-captions.py <capture dir> <dir with dp_feature-*.png> [...]')
captures = Path(sys.argv[1])

ok = True
for directory in (Path(a) for a in sys.argv[2:]):
    for path in sorted(directory.glob('dp_feature-*.png')):
        kind = path.stem.removeprefix('dp_feature-').rsplit('-', 1)[0]
        image = Image.open(path).convert('RGB')
        width, height = image.size
        print(f'{path.name} {width} x {height}')
        if (width, height) != (1500, 900):
            print('   FAIL: not 1500 x 900')
            ok = False
        # The frame is found by its own border, so a frame that was cut off at
        # the edge of the canvas cannot pass.
        found = frame_of(image)
        frame_left = {'cover': 890, 'solve': 950, 'result': 950}[kind]
        if found is None:
            print('   screenshot frame: not a closed rectangle, it touches the edge of the canvas FAIL')
            ok = False
        else:
            left, top, right, bottom = found
            frame_left = left - 6
            fits = 24 <= top and bottom <= height - 25
            print(f'   screenshot frame: x {left}-{right}, y {top}-{bottom}, {right - left + 1} x {bottom - top + 1} px '
                  f'{"OK" if fits else "FAIL: closer than 24 px to the top or bottom"}')
            ok &= fits
            # Inside the 2 px border lies the capture. Compare it with the capture.
            # Resampling rounds sizes, so the two may differ by a pixel or two;
            # the comparison is made on the part they have in common.
            inner = image.crop((left + 2, top + 2, right - 1, bottom - 1))
            want = expected_frame(captures, kind)
            common = (min(inner.width, want.width), min(inner.height, want.height))
            if abs(inner.width - want.width) > 3 or abs(inner.height - want.height) > 3:
                print(f'   frame content: {inner.width} x {inner.height} but the capture scales to {want.width} x {want.height} FAIL')
                ok = False
            else:
                a, b = inner.crop((0, 0, *common)), want.crop((0, 0, *common))
                difference = ImageChops.difference(a, b).convert('L')
                matching = sum(1 for value in difference.getdata() if value <= TOLERANCE)
                share = matching / (common[0] * common[1])
                print(f'   frame content: {share * 100:.1f}% of the pixels match the capture '
                      f'{"OK" if share >= MIN_MATCH else "FAIL: the frame is empty, painted over, or not this capture"}')
                ok &= share >= MIN_MATCH
        boxes = []
        lowest = 0
        for colour, size, face, x, y, text in layouts()[kind]:
            right = x + round(compose.font(size, face).getlength(text))
            ground = [(gx, gy) for gy in range(y + 3, y + size - 3) for gx in range(right + 8, frame_left - 8, 2)]
            worst = max(ground, key=lambda q: rel(image.getpixel(q)))
            ratio = contrast(colour, image.getpixel(worst))
            room = frame_left - right
            print(f'   {size:>2}px y {y:<3} x {x}..{right:<4} | room to frame {room:>3} px | brightest ground '
                  f'{image.getpixel(worst)} | contrast {ratio:5.1f}:1 {"OK" if ratio >= MIN_CONTRAST else "FAIL"}')
            ok &= ratio >= MIN_CONTRAST and room >= 12
            boxes.append((x - 6, y - 6, right + 6, y + size + 10))
            lowest = max(lowest, y + size + 10)

        # The town band begins where lit windows spread across whole rows. The
        # search starts below the lowest caption, so a caption is never taken
        # for the band. The band must start soon after the captions and hold a
        # real number of windows.
        def bright_on(y: int, span: int) -> int:
            return sum(1 for tx in range(0, span, 5) if rel(image.getpixel((tx, y))) > STRAY)

        start = ((lowest + 14) // 5) * 5
        town_top = next((y for y in range(start, height, 5) if bright_on(y, frame_left) > 12), None)
        windows = sum(bright_on(y, width) for y in range(town_top or height, height, 5))
        ok_band = bool(town_top) and town_top > lowest and windows > 300
        print(f'   town band: first bright row y = {town_top} (searched from y {start}), lowest caption ends y = {lowest}, '
              f'bright samples in the band: {windows} {"OK" if ok_band else "FAIL"}')
        ok &= ok_band

        # Stray text above the town band, left of the frame and outside every
        # caption box. Text is the one bright thing that spreads sideways: a
        # line of it covers many columns within one band of rows. The moon and
        # stars are round and apart, so they never do. (Checked against a build
        # that used the preview's tagline rows as sky: those bands held bright
        # samples across 33 of 44 columns; a clean build holds none.)
        limit = town_top or height
        leaky = []
        for top in range(0, limit, 30):
            columns: set[int] = set()
            for sy in range(top, min(top + 30, limit), 2):
                for sx in range(0, frame_left, 2):
                    if rel(image.getpixel((sx, sy))) > STRAY and not any(
                        a <= sx <= c and b <= sy <= d for a, b, c, d in boxes
                    ):
                        columns.add(sx // 20)
            if len(columns) >= 6:
                leaky.append((top, len(columns)))
        print(f'   stray text above the town: {len(leaky)} row bands with bright samples across '
              f'6 or more columns {"OK" if not leaky else "FAIL"}')
        for top, count in leaky[:5]:
            print(f'      rows {top}-{top + 29}: {count} columns')
        ok &= not leaky
print('RESULT:', 'all captions readable, no stray text, town below the captions' if ok else 'PROBLEMS FOUND')
sys.exit(0 if ok else 1)
