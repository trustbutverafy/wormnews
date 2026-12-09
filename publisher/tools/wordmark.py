# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools", "uharfbuzz"]
# ///
"""Draw the banner: "worm news" as outlines of Newsreader Bold at its largest optical size, spaced by hand.

    uv run tools/wordmark.py <Newsreader[opsz,wght].ttf>  >  site/wordmark.svg

The font is github.com/google/fonts, ofl/newsreader (SIL Open Font License). The banner is a drawing and not text so that
its spacing is exactly this, it fills the measure from edge to edge at every width, and it never waits for a font.

Spacing, in font units (2000 to the em), on top of the font's own kerning:
  TRACK  taken from every gap. The font is spaced for reading; a banner this size wants its letters closer.
  PAIRS  what one pair gets back. At TRACK alone the r's flag lands on the m's serif.
  SPACE  the word space, narrower than the font's 432 so the two words stay one name.
"""
import sys
from io import BytesIO

import uharfbuzz as hb
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

TEXT = 'worm news'
WGHT, OPSZ = 700, 72
TRACK = -60
PAIRS = {'rm': 12}
SPACE = 365


def main(font_path):
    font = instancer.instantiateVariableFont(TTFont(font_path), {'wght': WGHT, 'opsz': OPSZ})
    data = BytesIO()
    font.save(data)
    buffer = hb.Buffer()
    buffer.add_str(TEXT)
    buffer.guess_segment_properties()
    hb.shape(hb.Font(hb.Face(data.getvalue())), buffer, {'kern': True, 'liga': False})

    glyphs, order = font.getGlyphSet(), font.getGlyphOrder()
    placed, x = [], 0
    for i, (info, position) in enumerate(zip(buffer.glyph_infos, buffer.glyph_positions)):
        name = order[info.codepoint]
        bounds = BoundsPen(glyphs)
        glyphs[name].draw(bounds)
        if bounds.bounds:
            placed.append((name, x, bounds.bounds))
        last = i == len(TEXT) - 1
        advance = SPACE if name == 'space' else position.x_advance
        x += advance + (0 if last else TRACK + PAIRS.get(TEXT[i : i + 2], 0))

    left = min(x + b[0] for _, x, b in placed)
    right = max(x + b[2] for _, x, b in placed)
    bottom = min(b[1] for _, _, b in placed)
    top = max(b[3] for _, _, b in placed)

    path = SVGPathPen(glyphs, ntos=lambda value: str(round(value)))
    for name, x, _ in placed:
        glyphs[name].draw(TransformPen(path, (1, 0, 0, -1, x - left, top)))
    print(
        f'<svg class="wordmark-art" viewBox="0 0 {round(right - left)} {round(top - bottom)}" role="img" '
        f'aria-label="{TEXT}" fill="currentColor"><path d="{path.getCommands()}"/></svg>'
    )


if __name__ == '__main__':
    main(sys.argv[1])
