"""Writes the Paprika sample exports in samples/ (run from the repo root: python3 scripts/make-paprika-samples.py).

A .paprikarecipe is one recipe as gzipped JSON; a .paprikarecipes is a zip of those. The photo is a
small generated PNG so the samples carry no third-party image.
"""
import base64, gzip, io, json, math, struct, zipfile, zlib


def png(width, height, pixel):
    rows = b''.join(b'\x00' + b''.join(bytes(pixel(x, y)) for x in range(width)) for y in range(height))
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b'')


def tart(x, y):
    # A lemon tart seen from above on a slate board.
    cx, cy, w, h = 300, 150, 600, 300
    d = math.hypot(x - cx, (y - cy) * 1.0)
    if d < 105:
        shade = 1 - d / 400
        return (int(250 * shade), int(214 * shade), int(70 * shade))
    if d < 122:
        return (196, 140, 72)
    return (54 + (x * 13 + y * 7) % 9, 60 + (x * 5 + y * 11) % 9, 66 + (x * 3 + y * 5) % 9)


photo = base64.b64encode(png(600, 300, tart)).decode()

lemon_tart = {
    'uid': '6F1A2B3C-0001-4E5F-8A9B-LEMONTART001',
    'name': 'Lemon Tart',
    'description': 'Sharp, silky lemon curd in a crisp sweet pastry case.',
    'ingredients': 'PASTRY\n175 g plain flour\n100 g cold butter, diced\n25 g icing sugar\n1 egg yolk\n1-2 tbsp cold water\n\nFILLING:\n4 lemons, zested and juiced\n150 g caster sugar\n4 large eggs\n150 ml double cream',
    'directions': 'Pastry:\nRub the butter into the flour and icing sugar until it looks like breadcrumbs. Stir in the yolk and enough water to bring it together.\nRoll out, line a 23 cm tart tin and chill for 30 minutes.\nBlind bake at 190°C for 15 minutes, then remove the beans and bake for 5 minutes more.\n\nFilling:\nWhisk the zest, juice, sugar, eggs and cream until smooth.\nPour into the warm case and bake at 150°C for 30-35 minutes, until just set with a slight wobble.\nCool completely before slicing.',
    'notes': 'Dust with icing sugar just before serving.\n\nKeeps in the fridge for 2 days.',
    'servings': '8 slices',
    'prep_time': '40 min',
    'cook_time': '55 min',
    'total_time': '2 hr',
    'source': 'Paprika sample',
    'source_url': 'https://example.com/lemon-tart',
    'categories': ['Dessert', 'Baking'],
    'difficulty': 'Medium',
    'rating': 5,
    'photo_data': photo,
    'image_url': None,
    'created': '2025-06-01 10:00:00',
    'hash': 'sample',
}

dal = {
    'uid': '6F1A2B3C-0002-4E5F-8A9B-REDLENTILDAL',
    'name': 'Red Lentil Dal',
    'description': '',
    'ingredients': '250 g red lentils, rinsed\n1 onion, finely chopped\n3 garlic cloves\n1 tbsp grated ginger\n1 tsp ground turmeric\n1 tsp cumin seeds\n400 ml coconut milk\n2 tbsp ghee or oil\nsalt',
    'directions': '1. Simmer the lentils in 750 ml water with the turmeric for 20 minutes, until soft.\n2. Fry the onion in the ghee until golden, then add the garlic, ginger and cumin for 1 minute.\n3. Stir the onion mixture and coconut milk into the lentils and season with salt.',
    'notes': '',
    'servings': '4',
    'prep_time': '10 min',
    'cook_time': '30 min',
    'total_time': '',
    'source': '',
    'source_url': '',
    'categories': ['Dinner'],
    'photo_data': None,
}

flatbread = {
    'uid': '6F1A2B3C-0003-4E5F-8A9B-YOGHURTBREAD',
    'name': 'Yoghurt Flatbreads',
    'ingredients': '250 g self-raising flour\n250 g plain yoghurt\n1/2 tsp salt',
    'directions': 'Mix everything into a soft dough and knead for 1 minute.\nDivide into 6 and roll out thinly.\nCook in a hot dry pan for 2 minutes a side.',
    'servings': '6 flatbreads',
    'prep_time': '10 min',
    'cook_time': '15 min',
    'categories': ['Bread', 'Quick'],
}


def paprikarecipe(recipe):
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode='wb', mtime=0) as gz:
        gz.write(json.dumps(recipe).encode())
    return buf.getvalue()


with open('samples/lemon-tart.paprikarecipe', 'wb') as f:
    f.write(paprikarecipe(lemon_tart))

buf = io.BytesIO()
with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
    for r in (lemon_tart, dal, flatbread):
        info = zipfile.ZipInfo(r['name'] + '.paprikarecipe', date_time=(2025, 6, 1, 10, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(info, paprikarecipe(r))
with open('samples/weeknight.paprikarecipes', 'wb') as f:
    f.write(buf.getvalue())
print('wrote samples/lemon-tart.paprikarecipe and samples/weeknight.paprikarecipes')
