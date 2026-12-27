# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools", "brotli"]
# ///
"""Latin-only web fonts, cut from the full files in public/fonts.

    uv run scripts/subset-fonts.py

Each keeps only the characters below and the variable axes the site uses.
globals.css serves them first; the full file loads only for other characters.
"""

from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FONTS = Path(__file__).parent.parent / "public" / "fonts"

# Keep in step with the unicode-range in globals.css.
RANGES = [
    (0x00, 0xFF),
    (0x2010, 0x2026),
    (0x20AC, 0x20AC),
    (0x2122, 0x2122),
    (0x2190, 0x2193),
    (0x2212, 0x2212),
]

# Source file, output name, and variable axes to pin or narrow. Balete keeps its
# italic axis: browsers set it for italic text.
SOURCES = [
    ("Berkeley-Mono-Variable", "Berkeley-Mono-Latin", {"wght": (400, 700), "wdth": 100, "slnt": 0}),
    ("balete-variablevf", "Balete-Latin", {"wght": (400, 700)}),
    ("HelveticaNowDisplay-Regular", "HelveticaNowDisplay-Regular-Latin", {}),
    ("HelveticaNowDisplay-Bold", "HelveticaNowDisplay-Bold-Latin", {}),
    ("Caveat-Regular", "Caveat-Latin", {}),
    ("MonsieurLaDoulaise-Regular", "MonsieurLaDoulaise-Latin", {}),
]

for source, output, axes in SOURCES:
    font = TTFont(FONTS / f"{source}.woff2")

    options = Options()
    options.hinting = False
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=[c for a, b in RANGES for c in range(a, b + 1)])
    subsetter.subset(font)

    if axes:
        font = instantiateVariableFont(font, axes)

    font.flavor = "woff2"
    font.save(FONTS / f"{output}.woff2")
    before, after = ((FONTS / f"{name}.woff2").stat().st_size for name in (source, output))
    print(f"{output}: {before / 1000:.0f} KB -> {after / 1000:.0f} KB")
