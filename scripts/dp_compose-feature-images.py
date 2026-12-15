#!/usr/bin/env python3
"""Composes the feature images for the Devpost page from real screenshots.

Reads the captures of scripts/dp_capture-screens.sh, which plays tonight's
board through real taps, and writes three 1500 x 900 images (the 5:3 ratio
Devpost recommends for project images). Nothing is drawn that the game does
not draw: the sky and the lit town are cut from its own preview screen.

    python3 scripts/dp_compose-feature-images.py <capture dir> <output dir>

The capture dir must hold, as produced by dp_capture-screens.sh for a night
whose solution is three taps:
    dp_splash-inline-700x512-first.png       town dark (sky source)
    dp_splash-inline-700x512-returned.png    town lit  (town source)
    dp_game-390x844-tap-2.png                the board one tap before the end
    dp_result-390-card.png                   the result card, share untouched

Check the result with scripts/dp_measure-captions.py. Needs Pillow.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

NIGHT = (11, 16, 36)
CREAM = (251, 244, 226)
MIST = (195, 203, 232)
LAMP = (255, 224, 138)
EDGE = (143, 155, 196)
FONT = '/System/Library/Fonts/Avenir Next.ttc'  # the game's own display font
HEAVY, MEDIUM = 8, 5  # faces inside the font collection

# Where the caption lines go. dp_measure-captions.py uses the same numbers.
COVER = [
    (CREAM, 84, HEAVY, 90, 150, 'Lumen Lane'),
    (MIST, 29, MEDIUM, 90, 274, 'A nightly light puzzle.'),
    (MIST, 29, MEDIUM, 90, 318, 'Turn the mirrors,'),
    (MIST, 29, MEDIUM, 90, 362, 'light every lamp.'),
    (LAMP, 27, MEDIUM, 90, 500, 'One board a day. The same one for every community.'),
]
COLLAGES = {
    'solve': (
        'The night',
        ['Tap a loose mirror', 'and the beam turns with it.', 'Lead it through every lamp.'],
        'dp_game-390x844-tap-2.png',
        True,
    ),
    'result': (
        'The result',
        ['Turns against par, your streak,', 'the community chart,', 'one tap to share, a vote.'],
        'dp_result-390-card.png',
        False,
    ),
}


def font(size: int, face: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT, size, index=face)


def fit(image: Image.Image, width: int) -> Image.Image:
    ratio = width / image.width
    return image.resize((width, round(image.height * ratio)), Image.LANCZOS)


def base(captures: Path) -> Image.Image:
    """The game's night sky above and its lit town along the bottom.

    Row map of the preview file, measured by brightness per row band. Rows
    32-127 hold the game's own title, 464-527 its tagline and player count,
    883-991 its Play button: none of those may be used. Rows 128-463 are sky
    with moon and stars. On a lit town, rows 570-855 are windows and 856-879
    its dark ground, with no text in them. Only those two bands are used, so
    no text of the game can leak under a caption.
    """
    dark = Image.open(captures / 'dp_splash-inline-700x512-first.png').convert('RGB')
    lit = Image.open(captures / 'dp_splash-inline-700x512-returned.png').convert('RGB')
    for image in (dark, lit):
        if image.size != (1400, 1024):
            raise SystemExit(
                f'expected a 1400 x 1024 preview capture, got {image.size[0]} x {image.size[1]}; '
                'the row map below would not apply'
            )
    sky = fit(dark.crop((0, 128, dark.width, 464)), 1500).resize((1500, 620), Image.LANCZOS)
    # Windows end at row 855; from there down it is the town's dark ground.
    town = fit(lit.crop((0, 560, lit.width, 858)), 1500).resize((1500, 330), Image.LANCZOS)

    canvas = Image.new('RGB', (1500, 900), NIGHT)
    canvas.paste(sky, (0, 0))
    # The town fades in over its first 130 rows, so there is no hard line.
    mask = Image.new('L', (1500, 330))
    for row in range(330):
        value = 255 if row >= 130 else round(255 * row / 130)
        mask.paste(value, (0, row, 1500, row + 1))
    canvas.paste(town, (0, 570), mask)
    return canvas


def framed(canvas: Image.Image, image: Image.Image, at: tuple[int, int]) -> None:
    """Pastes a capture and draws a border around it. The border is only an outline:
    a fill here paints over the capture that was just pasted."""
    x, y = at
    canvas.paste(image, (x, y))
    ImageDraw.Draw(canvas).rectangle(
        [x - 3, y - 3, x + image.width + 2, y + image.height + 2],
        outline=EDGE,
        width=2,
    )


def board_only(shot: Path, width: int) -> Image.Image:
    """The upper 47.5% of a full-page phone capture: the board, before the result card."""
    image = Image.open(shot).convert('RGB')
    return fit(image.crop((0, 0, image.width, round(image.height * 0.475))), width)


def words(canvas: Image.Image, lines: list[tuple[tuple, int, int, int, int, str]]) -> None:
    draw = ImageDraw.Draw(canvas)
    for colour, size, face, x, y, text in lines:
        draw.text((x, y), text, font=font(size, face), fill=colour, anchor='la')


def cover(captures: Path) -> Image.Image:
    canvas = base(captures)
    framed(canvas, board_only(captures / 'dp_game-390x844-tap-2.png', 540), (900, 60))
    words(canvas, COVER)
    return canvas


def collage(captures: Path, name: str) -> Image.Image:
    title, lines, shot, is_board = COLLAGES[name]
    canvas = base(captures)
    margin = 60
    if is_board:
        image = board_only(captures / shot, 430)
    else:
        # A tall capture (the result card) is fitted by height instead, so that
        # none of it is cut off at the top or bottom of the canvas.
        whole = Image.open(captures / shot).convert('RGB')
        width = min(430, round(whole.width * (900 - 2 * margin) / whole.height))
        image = fit(whole, width)
    if image.height > 900 - 2 * margin:
        raise SystemExit(f'{shot} is {image.height} px tall at its width; it would be cut off')
    framed(canvas, image, (960, (900 - image.height) // 2))
    words(canvas, [(CREAM, 84, HEAVY, 90, 230, title)] + [(MIST, 29, MEDIUM, 90, 354 + i * 44, t) for i, t in enumerate(lines)])
    return canvas


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('usage: dp_compose-feature-images.py <capture dir> <output dir>')
    source, target = Path(sys.argv[1]), Path(sys.argv[2])
    target.mkdir(parents=True, exist_ok=True)
    images = {'cover': cover(source), **{name: collage(source, name) for name in COLLAGES}}
    for name, image in images.items():
        path = target / f'dp_feature-{name}-1500x900.png'
        image.save(path, optimize=True)
        print(path.name, image.size, path.stat().st_size, 'bytes')
