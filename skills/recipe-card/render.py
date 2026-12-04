#!/usr/bin/env python3
"""Fill template.html with one recipe and write it to the Orca chat visuals folder.

Usage: python3 -I render.py <recipe.json | -> [--photo <image file>] [--view style=card|book,scale=2,units=orig|us|metric]
Prints the new file's bare name on success. Exits 2 when ORCA_CHAT_SCRATCH_DIR
is unset or not writable (fall back to Markdown), 1 on bad input.

Everything is read from this script's own folder (template.html, fonts/), so the skill folder
works wherever it is linked or copied. The page embeds EB Garamond (fonts/, SIL OFL) for the
Cookbook style and the photo as data: URLs. Orca refuses files over 512 KB, so the card aims for
TARGET_BYTES: the photo is shrunk to fit, then the fonts are dropped (the Cookbook falls back to
the system serif), then the photo. Photos are shrunk with macOS's sips; without it a photo is
used as it is when it already fits PHOTO_BUDGET, and left out otherwise.
"""
import base64
import html
import json
import os
import re
import secrets
import struct
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
MAX_BYTES = 500 * 1024  # Orca's limit is 512 KB per file; never write more than this.
TARGET_BYTES = 450 * 1024  # what a card with photo and fonts should stay under
PHOTO_BUDGET = 200 * 1024  # the JPEG itself, before base64
PHOTO_WIDTHS = (900, 640, 480, 320)
SIPS = "/usr/bin/sips"  # macOS's image tool
# A photo used as it is (no sips): its type from the first bytes.
MAGIC = ((b"\x89PNG\r\n\x1a\n", "image/png"), (b"\xff\xd8\xff", "image/jpeg"), (b"GIF8", "image/gif"))
FONT_FILES = (
    ("eb-garamond-latin-400-normal.woff2", 400, "normal"),
    ("eb-garamond-latin-400-italic.woff2", 400, "italic"),
    ("eb-garamond-latin-600-normal.woff2", 600, "normal"),
)
FONT_SLOT = "/*__FONT_FACES__*/"
DATA_SLOT = "__RECIPE_JSON__"

# Recipe apps and their tools spell some fields differently (Paprika's export uses snake_case,
# a Paprika MCP server may use camelCase); map them to one shape.
ALIASES = {
    "prep_time": ["prep_time", "prepTime"],
    "cook_time": ["cook_time", "cookTime"],
    "total_time": ["total_time", "totalTime"],
    "source_url": ["source_url", "sourceUrl"],
}
FIELDS = ["name", "description", "servings", "difficulty", "source", "author", "locale", "ingredients", "directions", "notes"]
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)


def view_arg(argv):
    # --view style=book,scale=2,units=metric: how the card opens (the reader can still change it).
    if "--view" not in argv:
        return None
    i = argv.index("--view")
    if i + 1 >= len(argv):
        return None
    view = {}
    for part in argv[i + 1].split(","):
        k, _, v = part.partition("=")
        k, v = k.strip(), v.strip()
        if k == "style" and v in ("card", "book", "cookbook"):
            view["style"] = "book" if v != "card" else "card"
        elif k == "units" and v in ("orig", "us", "metric"):
            view["units"] = v
        elif k == "scale":
            try:
                view["scale"] = float(eval_fraction(v))
            except ValueError:
                pass
    return view or None


def eval_fraction(v):
    if "/" in v:
        a, b = v.split("/", 1)
        return float(a) / float(b)
    return float(v)


def normalize(raw):
    out = {}
    for f in FIELDS:
        v = raw.get(f)
        if v not in (None, ""):
            out[f] = str(v)
    for key, names in ALIASES.items():
        for n in names:
            if raw.get(n) not in (None, ""):
                out[key] = str(raw[n])
                break
    # The Cookbook's kicker is the first tag. Paprika's synced categories are bare UIDs: skip those.
    for key in ("tags", "categories"):
        v = raw.get(key)
        if isinstance(v, str):
            v = [t.strip() for t in v.split(",")]
        if isinstance(v, list):
            tags = [str(t).strip() for t in v if isinstance(t, str) and t.strip() and not UUID.match(t.strip())]
            if tags:
                out["tags"] = tags
                break
    return out


def header_width(data):
    """A PNG's or JPEG's width from its header, or 0."""
    if data.startswith(MAGIC[0][0]) and len(data) >= 24:
        return struct.unpack(">I", data[16:20])[0]
    i = 2
    while data.startswith(MAGIC[1][0]) and i + 9 < len(data) and data[i] == 0xFF:
        marker, length = data[i + 1], struct.unpack(">H", data[i + 2:i + 4])[0]
        if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
            return struct.unpack(">H", data[i + 7:i + 9])[0]
        i += 2 + length
    return 0


def photo_width(path):
    if os.path.exists(SIPS):
        r = subprocess.run([SIPS, "-g", "pixelWidth", path], capture_output=True, text=True)
        m = re.search(r"pixelWidth:\s*(\d+)", r.stdout)
        return int(m.group(1)) if m else 0
    with open(path, "rb") as f:
        return header_width(f.read(1 << 16))


def photo_as_is(path):
    """The photo unchanged as a data URL, when it's a PNG, JPEG or GIF within PHOTO_BUDGET."""
    with open(path, "rb") as f:
        data = f.read(PHOTO_BUDGET + 1)
    mime = next((m for magic, m in MAGIC if data.startswith(magic)), None)
    if mime and len(data) <= PHOTO_BUDGET:
        yield f"data:{mime};base64," + base64.b64encode(data).decode()


def photo_variants(path):
    """Data URLs of the photo, largest first, each within PHOTO_BUDGET: JPEGs shrunk with macOS sips,
    or without sips the file as it is, if it fits."""
    if not os.path.exists(SIPS):
        yield from photo_as_is(path)
        return
    native = photo_width(path)
    widths = [w for w in PHOTO_WIDTHS if not native or w <= native] or [native]
    with tempfile.TemporaryDirectory() as tmp:
        for i, width in enumerate(widths):
            dst = os.path.join(tmp, f"p{i}.jpg")
            r = subprocess.run(
                [SIPS, "-s", "format", "jpeg", "-s", "formatOptions", "70",
                 "--resampleWidth", str(width), path, "--out", dst],
                capture_output=True,
            )
            if r.returncode != 0 or not os.path.exists(dst):
                return
            with open(dst, "rb") as f:
                data = f.read()
            if len(data) <= PHOTO_BUDGET:
                yield "data:image/jpeg;base64," + base64.b64encode(data).decode()


def font_faces():
    faces = []
    for file, weight, style in FONT_FILES:
        with open(os.path.join(HERE, "fonts", file), "rb") as f:
            url = "data:font/woff2;base64," + base64.b64encode(f.read()).decode()
        faces.append(
            f'@font-face {{ font-family: "RC Garamond"; src: url("{url}") format("woff2"); '
            f"font-weight: {weight}; font-style: {style}; font-display: swap; }}"
        )
    return "\n".join(faces)


def build(template, recipe, fonts):
    data = json.dumps(recipe, ensure_ascii=False)
    # Keep the JSON from closing its <script> tag early.
    data = data.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    page = template.replace(FONT_SLOT, fonts, 1)
    page = re.sub(r"<title>.*?</title>", lambda _: "<title>" + html.escape(recipe["name"]) + "</title>", page, count=1)
    return page.replace(DATA_SLOT, data, 1)


def size(page):
    return len(page.encode("utf-8"))


def compose(template, recipe, photos, fonts):
    """The richest page within TARGET_BYTES: photo and fonts, then a smaller photo, then no
    fonts, then no photo. Returns (page, has_photo, has_fonts); the page may still be too big."""
    tries = []
    for url in photos:
        tries.append((url, True))
    for url in photos:
        tries.append((url, False))
    tries += [(None, True), (None, False)]
    page = None
    for url, with_fonts in tries:
        r = dict(recipe)
        if url:
            r["photo_data_url"] = url
        else:
            r.pop("photo_data_url", None)
            r.pop("photo_wide", None)
        page = build(template, r, fonts if with_fonts else "")
        if size(page) <= TARGET_BYTES:
            return page, bool(url), with_fonts
    return page, False, False


def main(argv):
    if not argv:
        print(__doc__, file=sys.stderr)
        return 1
    scratch = os.environ.get("ORCA_CHAT_SCRATCH_DIR", "")
    if not scratch or not os.path.isdir(scratch) or not os.access(scratch, os.W_OK):
        print("ORCA_CHAT_SCRATCH_DIR unset or not writable: use Markdown", file=sys.stderr)
        return 2

    src = argv[0]
    try:
        if src == "-":
            raw = json.load(sys.stdin)
        else:
            with open(src, encoding="utf-8") as f:
                raw = json.load(f)
    except (OSError, ValueError) as e:
        print(f"cannot read recipe: {e}", file=sys.stderr)
        return 1
    if isinstance(raw, dict) and isinstance(raw.get("recipe"), dict):
        raw = raw["recipe"]
    if not isinstance(raw, dict):
        print("recipe is not a JSON object", file=sys.stderr)
        return 1
    recipe = normalize(raw)
    if not recipe.get("name"):
        print("recipe has no name", file=sys.stderr)
        return 1

    photos = []
    view = view_arg(argv)
    if view:
        recipe["view"] = view

    if "--photo" in argv:
        i = argv.index("--photo")
        if i + 1 < len(argv) and os.path.isfile(argv[i + 1]):
            photos = list(photo_variants(argv[i + 1]))
            if photos:
                recipe["photo_wide"] = photo_width(argv[i + 1]) >= 600
            else:
                print("--photo: could not fit the photo in the card, card made without it", file=sys.stderr)
        else:
            print("--photo: no such file, card made without it", file=sys.stderr)

    with open(os.path.join(HERE, "template.html"), encoding="utf-8") as f:
        template = f.read()
    page, has_photo, _ = compose(template, recipe, photos, font_faces())
    if photos and not has_photo:
        print("--photo: the card had no room for the photo, card made without it", file=sys.stderr)
    if size(page) > MAX_BYTES:
        print("card is over 512 KB: use Markdown", file=sys.stderr)
        return 1
    return write(page, recipe["name"], scratch)


def write(page, name, scratch):
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40] or "recipe"
    fname = f"recipe-{slug}-{secrets.token_hex(3)}.html"
    with open(os.path.join(scratch, fname), "w", encoding="utf-8") as f:
        f.write(page)
    print(fname)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
