"""Writes samples/recipe-box.paprikarecipes, a fifteen-recipe Paprika export for demoing the archive
search box and category filter (run from the repo root: python3 scripts/make-sample-archive.py).

The recipes were written for this sample. They share ingredients (lemon, chickpeas, garlic, coconut milk)
and categories so search and filtering have something to show, and mix US and metric units. The two
photos are small generated PNGs, so the archive carries no third-party image. The output is
byte-for-byte reproducible.
"""
import base64, gzip, io, json, math, struct, zipfile, zlib


def png(width, height, pixel):
    rows = b''.join(b'\x00' + b''.join(bytes(pixel(x, y)) for x in range(width)) for y in range(height))
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b'')


def soup_bowl(x, y):
    # A bowl of golden soup with a swirl of yoghurt, on a pale wooden table.
    cx, cy = 240, 160
    d = math.hypot(x - cx, y - cy)
    if d < 110:
        swirl = math.hypot(x - cx - 20 * math.cos(d / 14), y - cy - 20 * math.sin(d / 14))
        if 20 < d < 70 and swirl < 18:
            return (246, 240, 226)
        shade = 1 - d / 500
        return (int(236 * shade), int(162 * shade), int(52 * shade))
    if d < 128:
        return (232, 228, 220)
    band = (y // 40) % 2
    return (206 - band * 10, 172 - band * 8, 128 - band * 6)


def chocolate_cake(x, y):
    # A round chocolate cake from above, dusted with sugar, on a green plate.
    cx, cy = 240, 160
    d = math.hypot(x - cx, y - cy)
    if d < 115:
        dust = (x * 7 + y * 13) % 23 == 0
        return (230, 222, 214) if dust else (86, 52, 36)
    if d < 140:
        return (120, 160, 128)
    return (244, 238, 228)


soup_photo = base64.b64encode(png(480, 320, soup_bowl)).decode()
cake_photo = base64.b64encode(png(480, 320, chocolate_cake)).decode()


def recipe(n, slug, **fields):
    base = {
        'uid': f'9C2D4E6F-{n:04d}-4A1B-8C3D-{slug.upper()[:12].ljust(12, "0")}',
        'name': '',
        'description': '',
        'ingredients': '',
        'directions': '',
        'notes': '',
        'nutritional_info': '',
        'servings': '',
        'prep_time': '',
        'cook_time': '',
        'total_time': '',
        'difficulty': '',
        'rating': 0,
        'source': '',
        'source_url': '',
        'categories': [],
        'photo_data': None,
        'image_url': None,
        'created': f'2025-{1 + n % 12:02d}-{1 + n:02d} 18:30:00',
        'hash': f'recipe-box-{n:02d}',
    }
    base.update(fields)
    return base


recipes = [
    recipe(1, 'lemonchickpea',
        name='Lemony Chickpea and Orzo Soup',
        description='A bright, brothy soup that comes together from the store cupboard. Finish with plenty of lemon.',
        ingredients='2 tbsp olive oil\n1 onion, finely chopped\n2 celery sticks, diced\n3 garlic cloves, sliced\n1.2 l vegetable stock\n2 x 400 g tins chickpeas, drained\n100 g orzo\n100 g baby spinach\n1 lemon, zested and juiced\nsalt and black pepper\n\nTO SERVE:\ngrated parmesan\ngood olive oil',
        directions='1. Warm the oil in a large pan and soften the onion and celery for 8 minutes.\n2. Add the garlic and cook for 1 minute more, then pour in the stock and chickpeas.\n3. Bring to a simmer, add the orzo and cook for 10-12 minutes, until the pasta is tender.\n4. Stir in the spinach until it wilts, then the lemon zest and juice. Season well.\n5. Serve with parmesan and a thread of olive oil.',
        notes='The orzo keeps drinking the broth, so add a splash of water when reheating.\n\nSwap the spinach for chopped kale; give it 5 minutes in the pot.',
        servings='4',
        prep_time='10 min',
        cook_time='25 min',
        total_time='35 min',
        difficulty='Easy',
        rating=5,
        source='Family notebook',
        categories=['Soup', 'Vegetarian', 'Dinner'],
        photo_data=soup_photo,
    ),
    recipe(2, 'chickpeabowl',
        name='Crispy Chickpea Grain Bowls',
        description='Roasted chickpeas and sweet potato over farro, with a lemon tahini dressing.',
        ingredients='BOWLS:\n1 (15 oz) can chickpeas, drained and patted dry\n1 large sweet potato, cut into 3/4 inch cubes\n2 tbsp olive oil\n1 tsp smoked paprika\n1 cup farro\n2 cups baby kale\n1/2 cup pickled red onion\n\nLEMON TAHINI DRESSING:\n1/4 cup tahini\n1 lemon, juiced\n1 small garlic clove, grated\n3-4 tbsp warm water\npinch of salt',
        directions='Bowls:\nHeat the oven to 425°F. Toss the chickpeas and sweet potato with the oil, paprika and a good pinch of salt.\nRoast on a sheet pan for 25-30 minutes, shaking once, until the chickpeas are crisp.\nMeanwhile simmer the farro in plenty of salted water for 25 minutes, then drain.\n\nDressing:\nWhisk the tahini, lemon juice and garlic, then loosen with warm water until pourable.\nDivide the farro and kale between bowls, top with the roasted chickpeas and sweet potato, the onion and the dressing.',
        notes='The dressing keeps for 5 days in the fridge and thickens as it sits.',
        servings='4 bowls',
        prep_time='15 min',
        cook_time='30 min',
        total_time='45 min',
        difficulty='Easy',
        rating=4,
        source='Lunch club',
        categories=['Dinner', 'Vegetarian'],
    ),
    recipe(3, 'roastchicken',
        name='Roast Chicken with Lemon and Thyme',
        description='The Sunday roast: a lemon in the cavity, butter under the skin, and a quick pan gravy.',
        ingredients='1 whole chicken (about 4 lb)\n4 tbsp soft butter\n1 tbsp fresh thyme leaves\n1 lemon, halved\n1 head of garlic, halved across\n2 lb small potatoes, halved\n1 cup chicken stock\nsalt and black pepper',
        directions='1. Take the chicken out of the fridge 30 minutes before cooking. Heat the oven to 425°F.\n2. Mash the butter with the thyme and plenty of salt and pepper. Push most of it under the breast skin and rub the rest over the top.\n3. Put the lemon halves and garlic in the cavity and sit the bird on the potatoes in a roasting tin.\n4. Roast for 1 hour 15 minutes, until the juices at the thigh run clear (165°F on a thermometer).\n5. Rest the chicken on a board for 15 minutes. Keep the potatoes warm.\n6. Set the tin over medium heat, add the stock and scrape up the browned bits. Squeeze in the roasted lemon and simmer for 3 minutes.',
        notes='A 3 lb bird needs about 1 hour.\n\nSave the carcass for stock.',
        servings='4-6',
        prep_time='15 min',
        cook_time='1 hr 20 min',
        total_time='2 hr',
        difficulty='Medium',
        rating=5,
        source="Nana's recipe cards",
        categories=['Dinner'],
    ),
    recipe(4, 'lemonpoppy',
        name='Lemon Poppy Seed Muffins',
        description='Tender, tangy muffins with a crackly lemon glaze.',
        ingredients='MUFFINS:\n2 cups all-purpose flour\n3/4 cup sugar\n2 tbsp poppy seeds\n2 tsp baking powder\n1/2 tsp baking soda\n1/2 tsp salt\n2 lemons, zested\n1 cup plain yogurt\n1/2 cup melted butter\n2 large eggs\n\nGLAZE:\n1 cup powdered sugar\n2-3 tbsp lemon juice',
        directions='Muffins:\nHeat the oven to 375°F and line a 12-cup muffin tin.\nRub the lemon zest into the sugar with your fingers, then whisk in the flour, poppy seeds, baking powder, soda and salt.\nIn another bowl whisk the yogurt, butter and eggs. Fold into the dry ingredients until just combined.\nFill the cups three quarters full and bake for 18-20 minutes, until a skewer comes out clean.\nCool in the tin for 10 minutes.\n\nGlaze:\nStir the lemon juice into the powdered sugar until thick but runny, and spoon over the warm muffins.',
        notes='Lumpy batter makes tender muffins; stop stirring as soon as the flour disappears.',
        servings='12 muffins',
        prep_time='15 min',
        cook_time='20 min',
        total_time='45 min',
        difficulty='Easy',
        rating=4,
        source='Bake sale binder',
        categories=['Baking', 'Breakfast'],
    ),
    recipe(5, 'pancakes',
        name='Buttermilk Pancakes',
        description='Fluffy Saturday pancakes. The batter rests while the pan heats.',
        ingredients='2 cups all-purpose flour\n2 tbsp sugar\n1 1/2 tsp baking powder\n1 tsp baking soda\n1/2 tsp salt\n2 cups buttermilk\n2 eggs\n3 tbsp melted butter, plus more for the pan\n1 tsp vanilla extract\nmaple syrup, to serve',
        directions='1. Whisk the flour, sugar, baking powder, soda and salt in a large bowl.\n2. In a jug whisk the buttermilk, eggs, butter and vanilla, then pour into the dry ingredients and stir until barely mixed.\n3. Rest the batter for 5 minutes while a griddle heats over medium heat.\n4. Butter the griddle and pour 1/4 cup of batter per pancake. Cook for 2-3 minutes, until bubbles pop on top, then flip and cook for 1 minute more.\n5. Keep warm in a 200°F oven while you cook the rest.',
        notes='No buttermilk? Stir 2 tbsp lemon juice into 2 cups milk and leave it for 10 minutes.',
        servings='4',
        prep_time='10 min',
        cook_time='20 min',
        total_time='30 min',
        difficulty='Easy',
        rating=5,
        categories=['Breakfast', 'Quick', 'Vegetarian'],
    ),
    recipe(6, 'overnightoats',
        name='Overnight Oats with Berries',
        description='Make it before bed, eat it on the way out of the door.',
        ingredients='80 g rolled oats\n150 ml milk\n100 g Greek yoghurt\n1 tbsp chia seeds\n2 tsp honey\n1/2 lemon, zested\n100 g mixed berries\n1 tbsp toasted almonds',
        directions='1. Stir the oats, milk, yoghurt, chia seeds, honey and lemon zest together in a jar.\n2. Cover and chill for at least 6 hours, or overnight.\n3. Loosen with a splash of milk and top with the berries and almonds.',
        notes='Keeps for 3 days in the fridge, so make a few jars at once.',
        servings='1',
        prep_time='5 min',
        total_time='6 hr 5 min',
        difficulty='Easy',
        rating=3,
        categories=['Breakfast', 'Quick', 'Vegetarian'],
    ),
    recipe(7, 'carrotsoup',
        name='Spiced Carrot and Ginger Soup',
        description='Velvety and warming, with coconut milk and a little heat.',
        ingredients='2 tbsp sunflower oil\n1 onion, chopped\n2 garlic cloves, crushed\n30 g fresh ginger, grated\n1 tsp ground cumin\n1/2 tsp chilli flakes\n750 g carrots, sliced\n1 l vegetable stock\n400 ml coconut milk\n1 lime, juiced\nfresh coriander, to serve',
        directions='1. Soften the onion in the oil for 8 minutes, then add the garlic, ginger, cumin and chilli for 1 minute.\n2. Add the carrots and stock, bring to the boil and simmer for 25 minutes, until the carrots are very soft.\n3. Pour in most of the coconut milk and blend until smooth.\n4. Season, add the lime juice, and serve with the rest of the coconut milk swirled on top and the coriander.',
        notes='Freezes well for up to 3 months.',
        servings='6',
        prep_time='15 min',
        cook_time='35 min',
        total_time='50 min',
        difficulty='Easy',
        rating=4,
        source='Winter soups folder',
        categories=['Soup', 'Vegetarian'],
    ),
    recipe(8, 'chickpeacurry',
        name='Chickpea and Spinach Curry',
        description='A twenty-minute curry from tins and a bag of spinach.',
        ingredients='2 tbsp oil\n1 onion, sliced\n3 garlic cloves, grated\n1 tbsp grated ginger\n2 tbsp medium curry paste\n400 g tin chopped tomatoes\n400 g tin chickpeas, drained\n400 ml coconut milk\n200 g spinach\n1/2 lemon, juiced\nrice or flatbreads, to serve',
        directions='1. Fry the onion in the oil for 6 minutes, until soft and starting to brown.\n2. Add the garlic, ginger and curry paste and cook for 2 minutes.\n3. Tip in the tomatoes, chickpeas and coconut milk and simmer for 10 minutes.\n4. Stir in the spinach a handful at a time, then add the lemon juice and season.',
        notes='Good with rice, or warm flatbreads to mop up the sauce.',
        servings='4',
        prep_time='5 min',
        cook_time='20 min',
        total_time='25 min',
        difficulty='Easy',
        rating=5,
        source='Family notebook',
        categories=['Dinner', 'Vegetarian', 'Quick'],
    ),
    recipe(9, 'friedrice',
        name='Weeknight Egg Fried Rice',
        description='The best use of yesterday\'s rice.',
        ingredients='3 cups cooked rice, cold\n3 eggs, beaten\n2 tbsp neutral oil\n3 garlic cloves, minced\n1 cup frozen peas and carrots\n4 scallions, sliced\n2 tbsp soy sauce\n1 tsp toasted sesame oil',
        directions='1. Heat a wok over high heat until it smokes, add 1 tbsp oil and scramble the eggs for 1 minute. Tip out.\n2. Add the rest of the oil, the garlic and the white parts of the scallions and stir-fry for 30 seconds.\n3. Add the rice and peas and carrots and stir-fry for 4-5 minutes, pressing the rice against the hot pan.\n4. Return the eggs, add the soy sauce and sesame oil, and toss with the green scallion tops.',
        notes='Fresh rice turns mushy. If that is all you have, spread it on a tray and chill it for 30 minutes first.',
        servings='2-3',
        prep_time='5 min',
        cook_time='10 min',
        total_time='15 min',
        difficulty='Easy',
        rating=4,
        categories=['Dinner', 'Quick'],
    ),
    recipe(10, 'seededloaf',
        name='No-Knead Seeded Loaf',
        description='A crusty loaf with almost no work: time does the kneading.',
        ingredients='DOUGH:\n450 g strong white flour\n50 g wholemeal flour\n10 g salt\n1/2 tsp instant yeast\n375 ml lukewarm water\n\nSEEDS:\n30 g sunflower seeds\n20 g pumpkin seeds\n1 tbsp poppy seeds',
        directions='1. Stir the flours, salt, yeast and most of the seeds together, add the water and mix to a shaggy dough.\n2. Cover and leave at room temperature for 12-18 hours, until bubbly and doubled.\n3. Turn out onto a floured board, fold into a ball and set it on baking paper. Prove for 1 hour.\n4. Put a lidded casserole in the oven and heat to 240°C for 30 minutes.\n5. Scatter the remaining seeds over the dough, lift it into the hot pot and bake covered for 30 minutes.\n6. Uncover and bake for 15 minutes more, until deep brown. Cool on a rack for 1 hour before slicing.',
        notes='Toast the seeds in a dry pan first for a nuttier loaf.',
        servings='1 loaf (12 slices)',
        prep_time='15 min',
        cook_time='45 min',
        total_time='14 hr',
        difficulty='Medium',
        rating=5,
        source='Bread notebook',
        categories=['Baking', 'Bread', 'Vegetarian'],
    ),
    recipe(11, 'chocolatecake',
        name='Chocolate Olive Oil Cake',
        description='Dark, damp and dairy-free, with a crackly top.',
        ingredients='150 ml mild olive oil, plus extra for the tin\n50 g cocoa powder\n125 ml boiling water\n2 tsp vanilla extract\n150 g ground almonds\n1/2 tsp bicarbonate of soda\n1 pinch salt\n200 g caster sugar\n3 large eggs\n1 orange, zested\nicing sugar, for dusting',
        directions='1. Heat the oven to 170°C. Oil a 23 cm springform tin and line the base.\n2. Whisk the cocoa into the boiling water until smooth, then stir in the vanilla. Leave to cool for 5 minutes.\n3. Mix the almonds, bicarbonate and salt.\n4. Beat the sugar, oil and eggs with the orange zest for 3 minutes, until pale and thick, then beat in the cocoa mixture and fold in the almonds.\n5. Pour into the tin and bake for 40-45 minutes, until the sides are set and the centre still a little damp.\n6. Cool in the tin for 10 minutes, then unclip and dust with icing sugar.',
        notes='Better on day two.\n\nGluten-free as written.',
        servings='8-10 slices',
        prep_time='15 min',
        cook_time='45 min',
        total_time='1 hr 10 min',
        difficulty='Easy',
        rating=5,
        source="Maria's kitchen",
        source_url='https://example.com/chocolate-olive-oil-cake',
        categories=['Baking', 'Dessert'],
        photo_data=cake_photo,
    ),
    recipe(12, 'applecrumble',
        name='Apple and Blackberry Crumble',
        description='Autumn in a baking dish.',
        ingredients='FILLING:\n2 lb cooking apples, peeled and sliced\n1 cup blackberries\n1/4 cup brown sugar\n1 tsp ground cinnamon\n1/2 lemon, juiced\n\nTOPPING:\n1 1/2 cups all-purpose flour\n4 oz cold butter, diced\n1/2 cup brown sugar\n1/2 cup rolled oats\npinch of salt',
        directions='Filling:\nHeat the oven to 350°F. Toss the apples and blackberries with the sugar, cinnamon and lemon juice and spread in a 9 x 13 inch dish.\n\nTopping:\nRub the butter into the flour until it looks like breadcrumbs, then stir in the sugar, oats and salt.\nScatter over the fruit without pressing it down.\nBake for 40-45 minutes, until golden and bubbling at the edges. Rest for 10 minutes before serving.',
        notes='Freeze the raw topping in a bag; it goes straight onto fruit from frozen.\n\nServe with custard or vanilla ice cream.',
        servings='6-8',
        prep_time='20 min',
        cook_time='45 min',
        total_time='1 hr 5 min',
        difficulty='Easy',
        rating=5,
        source="Nana's recipe cards",
        categories=['Dessert', 'Baking', 'Vegetarian'],
    ),
    recipe(13, 'minestrone',
        name='Big Pot Minestrone',
        description='A forgiving vegetable soup: use whatever is in the crisper drawer.',
        ingredients='3 tbsp olive oil\n1 onion, diced\n2 carrots, diced\n2 celery stalks, diced\n4 garlic cloves, chopped\n2 tbsp tomato paste\n1 (28 oz) can crushed tomatoes\n2 quarts vegetable stock\n1 parmesan rind (optional)\n1 (15 oz) can cannellini beans, drained\n1 (15 oz) can chickpeas, drained\n1 cup small pasta\n2 cups chopped kale\n1/2 cup grated parmesan',
        directions='1. Cook the onion, carrots and celery in the oil over medium heat for 10 minutes.\n2. Add the garlic and tomato paste and cook for 2 minutes, stirring.\n3. Add the tomatoes, stock and parmesan rind and simmer for 20 minutes.\n4. Add the beans, chickpeas and pasta and simmer for 10 minutes more, then stir in the kale for the last 3 minutes.\n5. Fish out the rind, season, and serve with the grated parmesan.',
        notes='Leave out the parmesan to keep it vegan.\n\nIt thickens overnight; thin with stock when reheating.',
        servings='8',
        prep_time='20 min',
        cook_time='45 min',
        total_time='1 hr 5 min',
        difficulty='Easy',
        rating=4,
        source='Winter soups folder',
        categories=['Soup', 'Vegetarian', 'Dinner'],
    ),
    recipe(14, 'salmontraybake',
        name='Lemon Garlic Salmon Traybake',
        description='Salmon, green beans and new potatoes on one tray.',
        ingredients='500 g new potatoes, halved\n2 tbsp olive oil\n4 salmon fillets\n200 g green beans, trimmed\n2 garlic cloves, crushed\n25 g butter, melted\n1 lemon, thinly sliced\nsmall bunch dill, chopped',
        directions='1. Heat the oven to 200°C. Toss the potatoes in half the oil on a large tray and roast for 20 minutes.\n2. Push the potatoes to the sides, add the beans and salmon, and drizzle with the rest of the oil.\n3. Mix the garlic into the melted butter, spoon it over the salmon and top each fillet with lemon slices.\n4. Roast for 12-15 minutes, until the salmon flakes easily. Scatter with dill.',
        notes='Thick fillets may need 3-4 minutes more.',
        servings='4',
        prep_time='10 min',
        cook_time='35 min',
        total_time='45 min',
        difficulty='Easy',
        rating=4,
        source='Lunch club',
        categories=['Dinner', 'Quick'],
    ),
    recipe(15, 'hummus',
        name='Extra-Smooth Hummus',
        description='Overcooking the chickpeas is the trick to a silky dip.',
        ingredients='1 (15 oz) can chickpeas, drained\n1/2 tsp baking soda\n1/3 cup tahini\n1 lemon, juiced\n1 garlic clove\n3-4 tbsp ice water\n1/2 tsp salt\n\nTO SERVE:\nolive oil\nsmoked paprika',
        directions='1. Simmer the chickpeas with the baking soda in plenty of water for 20 minutes, until falling apart. Drain.\n2. Blend the lemon juice, garlic and salt and leave for 5 minutes to mellow.\n3. Add the tahini and blend, then the warm chickpeas, adding ice water until very smooth. Blend for a full 3 minutes.\n4. Spread in a shallow bowl, drizzle with oil and dust with paprika.',
        notes='Keeps for 4 days in the fridge.',
        servings='6',
        prep_time='5 min',
        cook_time='20 min',
        total_time='30 min',
        difficulty='Easy',
        rating=5,
        source='Family notebook',
        categories=['Snack', 'Vegetarian', 'Quick'],
    ),
]


def paprikarecipe(r):
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode='wb', mtime=0) as gz:
        gz.write(json.dumps(r).encode())
    return buf.getvalue()


buf = io.BytesIO()
with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
    for r in recipes:
        info = zipfile.ZipInfo(r['name'] + '.paprikarecipe', date_time=(2025, 6, 1, 10, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(info, paprikarecipe(r))
with open('samples/recipe-box.paprikarecipes', 'wb') as f:
    f.write(buf.getvalue())
print(f'wrote samples/recipe-box.paprikarecipes ({len(recipes)} recipes, {len(buf.getvalue())} bytes)')
