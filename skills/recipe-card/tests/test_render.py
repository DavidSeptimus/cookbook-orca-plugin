"""Tests for render.py. Run from anywhere, with the path to this folder:
python3 -I -m unittest discover -s <skill folder>/tests
(from the plugin repository: python3 -I -m unittest discover -s skills/recipe-card/tests)
"""
import json
import os
import random
import re
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib

SKILL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RENDER = os.path.join(SKILL, "render.py")
sys.path.insert(0, SKILL)
sys.dont_write_bytecode = True
import render  # noqa: E402

RECIPE = {
    "name": "Test Soup",
    "prepTime": "10 min",
    "cook_time": "20 min",
    "totalTime": "30 min",
    "sourceUrl": "https://example.com/soup",
    "source": "Example",
    "servings": "4",
    "ingredients": "2 cups stock\n1 tsp salt",
    "directions": "Simmer 20 minutes.",
    "categories": ["3F2504E0-4F89-11D3-9A0C-0305E82C3301", "Soups"],
}


def png(path, width, height, noise):
    """A PNG without any imaging library: random noise (hard to compress) or a flat gradient."""
    rnd = random.Random(7)
    rows = b"".join(
        b"\x00" + (bytes(rnd.getrandbits(8) for _ in range(width * 3)) if noise
                   else bytes((x * 255 // width, y * 255 // height, 128)[c] for x in range(width) for c in range(3)))
        for y in range(height)
    )

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(rows, 6)) + chunk(b"IEND", b""))


def recipe_json(page):
    m = re.search(r'<script id="recipe-data" type="application/json">(.*?)</script>', page, re.S)
    return json.loads(m.group(1))


class RenderTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.scratch = os.path.join(self.tmp.name, "scratch")
        os.mkdir(self.scratch)

    def tearDown(self):
        self.tmp.cleanup()

    def run_render(self, recipe, *args, env_dir="scratch"):
        src = os.path.join(self.tmp.name, "r.json")
        with open(src, "w", encoding="utf-8") as f:
            json.dump(recipe, f)
        env = {k: v for k, v in os.environ.items() if k != "ORCA_CHAT_SCRATCH_DIR"}
        if env_dir == "scratch":
            env["ORCA_CHAT_SCRATCH_DIR"] = self.scratch
        elif env_dir is not None:
            env["ORCA_CHAT_SCRATCH_DIR"] = env_dir
        r = subprocess.run([sys.executable, "-I", RENDER, src, *args], capture_output=True, text=True, env=env)
        page = None
        if r.returncode == 0:
            with open(os.path.join(self.scratch, r.stdout.strip()), encoding="utf-8") as f:
                page = f.read()
        return r, page

    def test_aliases_and_wrapper(self):
        r, page = self.run_render({"recipe": RECIPE})
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertRegex(r.stdout.strip(), r"^recipe-test-soup-[0-9a-f]{6}\.html$")
        data = recipe_json(page)
        self.assertEqual(data["prep_time"], "10 min")
        self.assertEqual(data["cook_time"], "20 min")
        self.assertEqual(data["total_time"], "30 min")
        self.assertEqual(data["source_url"], "https://example.com/soup")
        self.assertEqual(data["tags"], ["Soups"], "Paprika's category UIDs are skipped")
        self.assertIn("<title>Test Soup</title>", page)

    def test_view_sets_how_the_card_opens(self):
        r, page = self.run_render(RECIPE, "--view", "style=cookbook,scale=1/3,units=metric")
        self.assertEqual(r.returncode, 0, r.stderr)
        view = recipe_json(page)["view"]
        self.assertEqual((view["style"], view["units"]), ("book", "metric"))
        self.assertAlmostEqual(view["scale"], 1 / 3)
        r, page = self.run_render(RECIPE, "--view", "style=fancy,units=klingon,scale=x")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertNotIn("view", recipe_json(page), "unknown values are ignored")

    def test_locale_passes_through_for_whose_measures(self):
        r, page = self.run_render(dict(RECIPE, locale="en_GB"))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(recipe_json(page)["locale"], "en_GB")

    def test_snake_case_fields_win_over_nothing(self):
        r, page = self.run_render({"name": "X", "prep_time": "5 min", "source_url": "https://a.b/"})
        self.assertEqual(r.returncode, 0, r.stderr)
        data = recipe_json(page)
        self.assertEqual((data["prep_time"], data["source_url"]), ("5 min", "https://a.b/"))

    def test_script_tags_in_fields_are_escaped(self):
        evil = dict(RECIPE, name="Soup </script><script>alert(1)</script> & <b>", notes="a </SCRIPT> b")
        r, page = self.run_render(evil)
        self.assertEqual(r.returncode, 0, r.stderr)
        with open(os.path.join(SKILL, "template.html"), encoding="utf-8") as f:
            template = f.read()
        self.assertEqual(page.lower().count("</script"), template.lower().count("</script"))
        self.assertNotIn("<script>alert", page)
        self.assertEqual(recipe_json(page)["name"], evil["name"], "the JSON still reads back exactly")
        self.assertIn("<title>Soup &lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;b&gt;</title>", page)

    def test_exit_2_without_scratch_dir(self):
        r, _ = self.run_render(RECIPE, env_dir=None)
        self.assertEqual(r.returncode, 2)
        r, _ = self.run_render(RECIPE, env_dir=os.path.join(self.tmp.name, "missing"))
        self.assertEqual(r.returncode, 2)
        self.assertEqual(os.listdir(self.scratch), [])

    def test_bad_input_exits_1(self):
        r, _ = self.run_render({"description": "no name"})
        self.assertEqual(r.returncode, 1)
        r, _ = self.run_render(["not", "an", "object"])
        self.assertEqual(r.returncode, 1)

    def test_fonts_embedded(self):
        r, page = self.run_render(RECIPE)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(page.count("@font-face"), 3)
        self.assertEqual(page.count("data:font/woff2;base64,"), 3)
        self.assertNotIn(render.FONT_SLOT, page)
        self.assertNotIn(render.DATA_SLOT, page)
        self.assertNotRegex(page, r"https?://(?!example\.com)", "no network URLs besides the recipe's own link")

    def test_small_photo_with_fonts_stays_under_target(self):
        photo = os.path.join(self.tmp.name, "thumb.png")
        png(photo, 280, 280, noise=False)
        r, page = self.run_render(RECIPE, "--photo", photo)
        self.assertEqual(r.returncode, 0, r.stderr)
        data = recipe_json(page)
        self.assertTrue(data["photo_data_url"].startswith("data:image/jpeg;base64,"))
        self.assertFalse(data["photo_wide"])
        self.assertEqual(page.count("@font-face"), 3)
        self.assertLessEqual(len(page.encode()), render.TARGET_BYTES)

    def test_noisy_wide_photo_is_shrunk_or_dropped_within_limit(self):
        photo = os.path.join(self.tmp.name, "noise.png")
        png(photo, 1400, 900, noise=True)
        r, page = self.run_render(RECIPE, "--photo", photo)
        self.assertEqual(r.returncode, 0, r.stderr)
        size = len(page.encode())
        self.assertLessEqual(size, render.TARGET_BYTES)
        data = recipe_json(page)
        if "photo_data_url" in data:
            self.assertTrue(data["photo_wide"])
            jpeg = len(data["photo_data_url"]) * 3 // 4
            self.assertLessEqual(jpeg, render.PHOTO_BUDGET + 3)

    def test_missing_photo_file_still_renders(self):
        r, page = self.run_render(RECIPE, "--photo", os.path.join(self.tmp.name, "nope.jpg"))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertNotIn("photo_data_url", recipe_json(page))


class ComposeTest(unittest.TestCase):
    """The fallback order, with a small template and fake photos so sizes are exact."""

    TEMPLATE = "<title>x</title><style>/*__FONT_FACES__*/</style><script>__RECIPE_JSON__</script>"

    def setUp(self):
        self.saved = render.TARGET_BYTES

    def tearDown(self):
        render.TARGET_BYTES = self.saved

    def compose(self, target, photos, fonts="F" * 1000):
        render.TARGET_BYTES = target
        page, has_photo, has_fonts = render.compose(self.TEMPLATE, {"name": "n", "photo_wide": True}, photos, fonts)
        return page, has_photo, has_fonts

    def test_everything_fits(self):
        _, p, f = self.compose(10_000, ["P" * 3000])
        self.assertEqual((p, f), (True, True))

    def test_smaller_photo_before_dropping_fonts(self):
        page, p, f = self.compose(3_500, ["P" * 3000, "P" * 2000])
        self.assertEqual((p, f), (True, True))
        self.assertIn("P" * 2000, page)
        self.assertNotIn("P" * 2001, page)

    def test_fonts_dropped_before_photo(self):
        page, p, f = self.compose(2_500, ["P" * 2000])
        self.assertEqual((p, f), (True, False))
        self.assertNotIn("F" * 1000, page)

    def test_photo_dropped_last(self):
        page, p, f = self.compose(1_500, ["P" * 2000])
        self.assertEqual((p, f), (False, True))
        self.assertNotIn("photo_wide", page)

    def test_nothing_fits_returns_bare_page(self):
        page, p, f = self.compose(10, ["P" * 2000])
        self.assertEqual((p, f), (False, False))
        self.assertNotIn("F" * 1000, page)


class NoSips(unittest.TestCase):
    """Off macOS there is no sips: a photo that already fits goes in as it is, a larger one is left out."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.sips = render.SIPS
        render.SIPS = os.path.join(self.tmp.name, "no-sips")
        self.addCleanup(setattr, render, "SIPS", self.sips)

    def test_small_png_is_used_as_it_is(self):
        photo = os.path.join(self.tmp.name, "thumb.png")
        png(photo, 280, 200, noise=False)
        urls = list(render.photo_variants(photo))
        self.assertEqual(len(urls), 1)
        self.assertTrue(urls[0].startswith("data:image/png;base64,"))
        self.assertEqual(render.photo_width(photo), 280)

    def test_large_photo_is_left_out(self):
        photo = os.path.join(self.tmp.name, "noise.png")
        png(photo, 1400, 900, noise=True)
        self.assertEqual(list(render.photo_variants(photo)), [])
        self.assertEqual(render.photo_width(photo), 1400)

    def test_jpeg_width_from_its_header(self):
        jpeg = b"\xff\xd8" + b"\xff\xe0" + struct.pack(">H", 16) + b"JFIF\x00" + bytes(9) + b"\xff\xc0" + struct.pack(">HBHH", 17, 8, 480, 640) + bytes(12)
        self.assertEqual(render.header_width(jpeg), 640)
        self.assertEqual(render.header_width(b"not an image"), 0)

    def test_unknown_file_is_left_out(self):
        other = os.path.join(self.tmp.name, "photo.heic")
        with open(other, "wb") as f:
            f.write(b"\x00\x00\x00\x18ftypheic" + bytes(100))
        self.assertEqual(list(render.photo_variants(other)), [])


if __name__ == "__main__":
    unittest.main()
