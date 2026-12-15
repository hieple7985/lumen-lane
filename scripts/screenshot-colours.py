#!/usr/bin/env python3
"""Count key colours in a screenshot, to check rendering without looking at it.

An AI agent that cannot see images can still verify a screen: every colour the
game paints means something, so a count per colour says what is on screen. This
found a real bug once: the browser's focus outline on an SVG group was scaled
into a slab across the board, visible only as a few thousand pixels of the
browser's focus blue and pure black.

Usage:
  python3 scripts/screenshot-colours.py shot.png [more.png ...]
  python3 scripts/screenshot-colours.py --fail-on focus-black shot.png

Only Python's standard library is used, and only 8-bit PNG files that are not
indexed (screenshots from headless Chrome qualify).
"""
import struct
import sys
import zlib

# name: (red, green, blue) and what it means on screen
COLOURS = {
    # The game's own colours (see src/client/index.css).
    "beam": ((255, 241, 196), "the beam core and the mirror focus ring"),
    "window": ((255, 224, 138), "lit windows in the skyline, and the outline of a focused HTML button"),
    "lamp": ((255, 201, 77), "a lit lamp, the lantern, a mirror frame"),
    # Colours the game never paints: the browser's default focus outline on an
    # SVG group, which it scales into a slab across the board.
    "focus-blue": ((153, 200, 255), "the browser's default focus outline"),
    "focus-black": ((16, 16, 16), "the dark edge of that outline"),
}


def read_png(path):
    """Returns (width, height, rows) where each row is a list of (r, g, b)."""
    data = open(path, "rb").read()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise SystemExit(f"{path}: not a PNG file")
    position, idat, width, height, depth, colour_type = 8, b"", None, None, None, None
    while position < len(data):
        length = struct.unpack(">I", data[position:position + 4])[0]
        kind = data[position + 4:position + 8]
        body = data[position + 8:position + 8 + length]
        position += 12 + length
        if kind == b"IHDR":
            width, height, depth, colour_type = struct.unpack(">IIBB", body[:10])
        elif kind == b"IDAT":
            idat += body
    if depth != 8 or colour_type not in (2, 6):
        raise SystemExit(f"{path}: only 8-bit truecolour PNG files are supported")
    bytes_per_pixel = 4 if colour_type == 6 else 3
    stride = width * bytes_per_pixel
    raw = zlib.decompress(idat)
    rows, previous, position = [], bytearray(stride), 0
    for _ in range(height):
        filter_type = raw[position]
        line = bytearray(raw[position + 1:position + 1 + stride])
        position += 1 + stride
        for i in range(stride):
            left = line[i - bytes_per_pixel] if i >= bytes_per_pixel else 0
            up = previous[i]
            corner = previous[i - bytes_per_pixel] if i >= bytes_per_pixel else 0
            if filter_type == 1:
                line[i] = (line[i] + left) & 255
            elif filter_type == 2:
                line[i] = (line[i] + up) & 255
            elif filter_type == 3:
                line[i] = (line[i] + ((left + up) >> 1)) & 255
            elif filter_type == 4:
                p_left, p_up, p_corner = abs(up - corner), abs(left - corner), abs(left + up - 2 * corner)
                predictor = left if p_left <= p_up and p_left <= p_corner else up if p_up <= p_corner else corner
                line[i] = (line[i] + predictor) & 255
        rows.append([(line[x * bytes_per_pixel], line[x * bytes_per_pixel + 1], line[x * bytes_per_pixel + 2]) for x in range(width)])
        previous = line
    return width, height, rows


def measure(path):
    width, height, rows = read_png(path)
    counts = {name: 0 for name in COLOURS}
    distinct = set()
    for row in rows:
        for pixel in row:
            distinct.add(pixel)
            for name, (rgb, _) in COLOURS.items():
                if pixel == rgb:
                    counts[name] += 1
    return width, height, counts, len(distinct)


def main(argv):
    forbid = []
    paths = list(argv)
    if "--fail-on" in paths:
        index = paths.index("--fail-on")
        forbid = paths[index + 1].split(",")
        del paths[index:index + 2]
    if not paths:
        raise SystemExit(__doc__)
    failed = False
    for path in paths:
        width, height, counts, distinct = measure(path)
        # A page that rendered has thousands of colours; a blank or failed one has a handful.
        verdict = "rendered" if distinct > 300 else "SUSPICIOUS: too few colours, did the page render?"
        print(f"{path} ({width}x{height}, {distinct} colours): {verdict}")
        for name, (_, meaning) in COLOURS.items():
            print(f"  {counts[name]:8d} px  {name:12s} {meaning}")
        for name in forbid:
            if name not in COLOURS:
                raise SystemExit(f"unknown colour '{name}'; choose from {', '.join(COLOURS)}")
            if counts[name]:
                failed = True
                print(f"  FAILED: {name} must not be present")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
