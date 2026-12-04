"""Writes the Recipes panel benchmark's workspaces into a folder outside the repo (scripts/bench-library.mjs
reads them). Run: python3 -I scripts/make-bench-data.py <out-dir>. Needs Pillow for the photos.

  archive-1000/export.paprikarecipes   1,000 recipes, each with a 100-300 KB JPEG, as Paprika exports them
  archive-3000/export.paprikarecipes   3,000 recipes, the same
  cook-3000/                           3,000 Cooklang files in 60 folders
  tree-100k/                           100,000 files in 10,000 folders, one of them a recipe

The recipes are generated text; the photos are noisy gradients, which compress like real food photos.
"""
import base64, gzip, io, json, os, random, sys, zipfile

from PIL import Image

out = sys.argv[1]
rng = random.Random(7)

DISHES = ['Soup', 'Stew', 'Curry', 'Salad', 'Bread', 'Cake', 'Tart', 'Pie', 'Risotto', 'Pasta', 'Tacos', 'Dal', 'Roast', 'Pilaf', 'Gratin']
ADJECTIVES = ['Lemony', 'Smoky', 'Spiced', 'Quick', 'Slow-cooked', 'Herby', 'Golden', 'Rustic', 'Weeknight', 'Crispy', 'Creamy', 'Charred']
MAINS = ['chickpea', 'lentil', 'chicken', 'squash', 'mushroom', 'tomato', 'potato', 'salmon', 'cauliflower', 'aubergine', 'pork', 'bean']
INGREDIENTS = ['olive oil', 'onion', 'garlic', 'cumin', 'coriander', 'chilli flakes', 'tinned tomatoes', 'stock', 'lemon', 'parsley',
               'butter', 'flour', 'sugar', 'eggs', 'milk', 'coconut milk', 'rice', 'ginger', 'paprika', 'yoghurt', 'spinach', 'feta']
UNITS = ['tbsp', 'tsp', 'cups', 'g', 'ml', 'cloves', '']
CATEGORIES = ['Dinner', 'Lunch', 'Breakfast', 'Baking', 'Soup', 'Quick', 'Vegetarian', 'Dessert', 'Sides', 'Freezer']
VERBS = ['Heat', 'Stir in', 'Add', 'Simmer', 'Whisk', 'Fold in', 'Season', 'Roast', 'Bake', 'Toast', 'Pour over', 'Scatter']


def photo(target):
    """A JPEG of about `target` bytes: a gradient under grain, like a phone photo of a plate."""
    w, h = 1024, 768
    base = Image.linear_gradient('L').resize((w, h)).convert('RGB')
    tint = Image.new('RGB', (w, h), (rng.randrange(120, 230), rng.randrange(80, 180), rng.randrange(40, 140)))
    img = Image.blend(base, tint, 0.6)
    noise = Image.effect_noise((w, h), 40).convert('RGB')
    for q in (92, 88, 84, 80, 75, 70, 64, 58, 50, 42, 35):
        for amount in (0.5, 0.35, 0.25, 0.18, 0.12, 0.08):
            buf = io.BytesIO()
            Image.blend(img, noise, amount).save(buf, 'JPEG', quality=q)
            if buf.tell() <= target:
                return buf.getvalue()
    return buf.getvalue()


def text_recipe(n):
    title = f'{rng.choice(ADJECTIVES)} {rng.choice(MAINS)} {rng.choice(DISHES).lower()} {n}'
    ings = rng.sample(INGREDIENTS, rng.randrange(6, 14))
    lines = [f'{rng.choice(["1", "2", "1/2", "3", "200", "400"])} {rng.choice(UNITS)} {i}'.replace('  ', ' ') for i in ings]
    steps = [f'{rng.choice(VERBS)} the {rng.choice(ings)} with the {rng.choice(ings)} for {rng.randrange(2, 40)} minutes, '
             f'stirring now and then until it {rng.choice(["softens", "thickens", "browns", "smells toasty"])}.' for _ in range(rng.randrange(4, 10))]
    return title, ings, lines, steps


def paprika_recipe(n, jpeg):
    title, _, lines, steps = text_recipe(n)
    r = {
        'uid': f'BENCH-{n:06d}', 'name': title, 'description': f'A {title.lower()} for a weeknight.',
        'ingredients': '\n'.join(lines), 'directions': '\n'.join(f'{i + 1}. {s}' for i, s in enumerate(steps)),
        'notes': 'Keeps three days in the fridge.\n\nFreezes well.', 'nutritional_info': '', 'servings': str(rng.randrange(2, 8)),
        'difficulty': '', 'prep_time': '15 min', 'cook_time': f'{rng.randrange(10, 90)} min', 'total_time': '',
        'source': 'Bench kitchen', 'source_url': '', 'image_url': None, 'photo': f'{n}.jpg', 'photo_hash': f'{n:064x}',
        'photo_large': None, 'photos': [], 'scale': None, 'hash': f'{n:064x}', 'categories': rng.sample(CATEGORIES, 2),
        'rating': rng.randrange(0, 6), 'in_trash': False, 'is_pinned': False, 'on_favorites': False, 'on_grocery_list': None,
        'created': '2024-01-01 10:00:00', 'photo_data': base64.b64encode(jpeg).decode(),
    }
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode='wb', mtime=0) as gz:
        gz.write(json.dumps(r).encode())
    return title, buf.getvalue()


def archive(count, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    pool = [photo(rng.randrange(100_000, 300_000)) for _ in range(40)]
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        for n in range(count):
            title, data = paprika_recipe(n, pool[n % len(pool)])
            z.writestr(f'{title}.paprikarecipe', data)
    print(path, os.path.getsize(path) // 1024 // 1024, 'MB')


def cook_files(count, root):
    for n in range(count):
        title, ings, _, steps = text_recipe(n)
        folder = os.path.join(root, f'section-{n % 60:02d}')
        os.makedirs(folder, exist_ok=True)
        body = '\n\n'.join(s.replace(f'the {ings[0]}', f'the @{ings[0]}{{2%tbsp}}', 1) + ' ~{10%minutes}' for s in steps)
        with open(os.path.join(folder, f'recipe-{n:04d}.cook'), 'w') as f:
            f.write(f'---\ntitle: {title}\nservings: 4\ntags: [{", ".join(rng.sample(CATEGORIES, 2))}]\n---\n\n{body}\n')
    print(root, count, 'files')


def code_tree(root, folders=10_000, files=100_000):
    """Ten thousand folders three deep (10 x 10 x 100), ten source files in each, one recipe."""
    made = 0
    for a in range(10):
        for b in range(10):
            for c in range(folders // 100):
                folder = os.path.join(root, f'pkg{a}', f'mod{b}', f'part{c:03d}')
                os.makedirs(folder, exist_ok=True)
                for f in range(files // folders):
                    with open(os.path.join(folder, f'File{f}.java'), 'w') as fh:
                        fh.write('class X {}\n')
                    made += 1
    with open(os.path.join(root, 'pkg0', 'dinner.cook'), 'w') as f:
        f.write('---\ntitle: Dinner\n---\n\nCook @rice{1%cup} ~{20%minutes}.\n')
    print(root, made, 'files')


archive(1000, os.path.join(out, 'archive-1000', 'export.paprikarecipes'))
archive(3000, os.path.join(out, 'archive-3000', 'export.paprikarecipes'))
cook_files(3000, os.path.join(out, 'cook-3000'))
code_tree(os.path.join(out, 'tree-100k'))
