"""Which colours of an OCAD map are printed over the lower purple of the course (IOF, Map Specifications: Printing and
Colour Definitions), so the server can draw the course between them (php/include/mapExport.php, mapExportDrawVectors).

ISOM 2017-2 (forest), from the top: upper purple, black 100%, blue 100% point symbols, brown 100% point symbols,
green 100% point symbols, blue 100% line symbols, dark green line symbols (green + black), brown 100% line symbols,
LOWER PURPLE, then all other colours (roads, the area symbols, yellow, green, ...).
ISSprOM 2019-2 (sprint), from the top: upper purple, white for course overprint, black 100%, green 100% point symbols,
LOWER PURPLE, then all other colours (dark green hedges, blue, brown, ...).

The colour is told by its CMYK and its name (Swedish and English names of the IOF templates), not by its place in the
colour table of the map: the older maps have their old colours at the top of the table, above the lower purple of the
templates added later (Sturkö, Torhamnslandet), and some have no lower purple at all.

flags(color): bit 1 = over the lower purple on a forest map, bit 2 = on a sprint map (1:4000 and 1:3000).
"""
import re
import unicodedata

FOREST = 1
SPRINT = 2


def normalized(name):
    text = unicodedata.normalize("NFKD", name or "")
    return "".join(ch for ch in text if not unicodedata.combining(ch)).lower()


def _has(name, words):
    return any(re.search(word, name) for word in words)


AREA_WORDS = [r"\byt", r"ytobjekt", r"ytsymbol", r"\barea", r"belagd", r"paved", r"fyllning", r"infill", r"trappa", r"stair"]
AREA = AREA_WORDS + [r"50%", r"70%", r"30%", r"20%"]
ROAD = [r"vag", r"road", r"street", r"mittlinje", r"sidlinje", r"middle ?line", r"side ?line", r"odlad", r"cultivat",
        r"sand"]
SPECIAL = [r"\bred\b", r"\brod\b", r"orange", r"route", r"silva"]


def kind(color):
    """The kind of the colour in the IOF tables: purple-lower, purple, special, white-over, white, black-over, black,
    blue-over, brown-over, green-point, dark-green-over or other (every other colour, under the lower purple)."""
    c, m, y, k = color.cmyk
    name = normalized(color.name)
    if c >= 95 and m >= 95 and y >= 95 and k >= 95:
        return "black-over"  # registration black (all colour separations)
    if "violett" in name or "purple" in name or (20 <= c <= 50 and m >= 70 and y <= 10 and k <= 10):
        return "purple-lower" if _has(name, [r"undre", r"lower"]) else "purple"
    if _has(name, SPECIAL):
        return "special"
    if c == 0 and m == 0 and y == 0 and k == 0:
        # the white of the railway (and of point symbols) over the black, the other whites are masks of the areas
        return "white-over" if _has(name, [r"jarnvag", r"rail", r"bush", r"buske", r"tree", r"trad"]) else "white"
    if k >= 90 and c <= 10 and m <= 10 and y <= 10:
        return "black" if _has(name, ROAD) else "black-over"
    if c >= 85 and y <= 10:
        return "other" if _has(name, AREA) else "blue-over"
    if m >= 44 and y >= 80 and c <= 30:
        return "other" if _has(name, AREA) else "brown-over"
    dark = c >= 56 and m <= 5 and y >= 70 and k >= 25
    if dark or _has(name, [r"morkgron", r"dark green", r"50% svart", r"50% black", r"green \+ black"]):
        # "Grön + 50% Svart" is the line, "... - Ytobjekt" the area
        return "other" if _has(name, AREA_WORDS) else "dark-green-over"
    if c >= 56 and m <= 5 and y >= 60 and k <= 15 and _has(name, [r"punkt", r"point"]):
        return "green-point"
    return "other"


FLAGS = {
    "purple": FOREST | SPRINT,
    "special": FOREST | SPRINT,
    "white-over": FOREST | SPRINT,
    "black-over": FOREST | SPRINT,
    "green-point": FOREST | SPRINT,
    "blue-over": FOREST,
    "brown-over": FOREST,
    "dark-green-over": FOREST,
}


def flags(color):
    return FLAGS.get(kind(color), 0)
