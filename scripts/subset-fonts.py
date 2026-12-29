# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools", "brotli"]
# ///
"""Latin-only Helvetica Now Regular, cut from the full file in public/fonts.

    uv run scripts/subset-fonts.py

It keeps only the characters below.
globals.css serves it first; the full file loads only for other characters.
"""

from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

FONTS = Path(__file__).parent.parent / "public" / "fonts"

# Keep in step with the unicode-range in globals.css.
RANGES = [
    (0x00, 0x17F),
    (0x218, 0x21B),
    (0x2010, 0x2026),
    (0x20AC, 0x20AC),
    (0x2122, 0x2122),
    (0x2190, 0x2193),
    (0x2212, 0x2212),
]

SOURCE = FONTS / "HelveticaNowDisplay-Regular.woff2"
OUTPUT = FONTS / "HelveticaNowDisplay-Regular-Latin.woff2"

font = TTFont(SOURCE)

options = Options()
options.hinting = False
subsetter = Subsetter(options)
subsetter.populate(unicodes=[c for a, b in RANGES for c in range(a, b + 1)])
subsetter.subset(font)

font.flavor = "woff2"
font.save(OUTPUT)
before, after = (path.stat().st_size for path in (SOURCE, OUTPUT))
print(f"{OUTPUT.stem}: {before / 1000:.0f} KB -> {after / 1000:.0f} KB")
