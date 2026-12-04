# Amounts and units

How Cookbook for Orca reads, scales, converts and shows amounts: the measures it assumes, where
their sizes come from, and the rounding it uses. The rule-by-rule behaviour, with examples, is in
[Scaling and units: the rules](reference.md#scaling-and-units-the-rules); this page is the
background. The code is `src/unit-table.ts` (units and their sizes), `src/units.ts` (scaling,
conversion and rounding), `src/region.ts` (whose measures a recipe uses), `src/kitchen.ts` (the
cook's exceptions to plain arithmetic) and `src/density.ts` (grams for cups of baking staples).

Everything here is display only. Scale, Units and Measures change what the card, Cook mode and the
printed page show; nothing converted or scaled is written to the file.

## Measures and their sizes

The card keeps every amount in millilitres, grams or millimetres while it works, using exact
definitions rather than kitchen approximations, and rounds only when it shows the result.

| Measure | US | UK | Australia | New Zealand |
|---|---|---|---|---|
| teaspoon | 4.92892 ml | 5 ml | 5 ml | 5 ml |
| tablespoon | 14.7868 ml | 15 ml | 20 ml | 15 ml |
| cup | 236.588 ml | 250 ml | 250 ml | 250 ml |
| fluid ounce | 29.5735 ml | 28.4130625 ml | 28.4130625 ml | 28.4130625 ml |
| pint | 473.176 ml | 568.26125 ml | 568.26125 ml | 568.26125 ml |
| quart | 946.353 ml | 1136.5225 ml | 1136.5225 ml | 1136.5225 ml |
| gallon | 3785.41 ml | 4546.09 ml | 4546.09 ml | 4546.09 ml |

Weights and lengths are the same everywhere: ounce 28.3495 g, pound 453.592 g, inch 25.4 mm.
The UK dessertspoon is 10 ml.

- **US customary** sizes are NIST's: the teaspoon, tablespoon, cup and fluid ounce are fractions
  of the US gallon of 231 cubic inches, and the avoirdupois pound is 453.59237 g (NIST Handbook 44,
  Appendix C). US nutrition labels use rounder household measures (a 240 ml cup, 15 ml tablespoon,
  5 ml teaspoon; 21 CFR 101.9), which is why `1 cup` shown in Metric reads `240 ml`: the exact
  236.6 ml rounds there anyway.
- **Imperial** sizes are the UK Weights and Measures Act 1985, Schedule 1: the gallon is exactly
  4.54609 litres, and the pint, quart and fluid ounce follow from it (8 pints, 4 quarts, 160 fluid
  ounces to the gallon). Older Australian and New Zealand recipes use the same pint.
- **The metric cup** of 250 ml is the cup of Australia, New Zealand and most British recipes written
  since metrication. **The Australian tablespoon** is 20 ml (four
  teaspoons); the UK and New Zealand tablespoon is 15 ml. A 5 ml difference is a third more baking
  soda or yeast, which is why the region matters for spoons as well as cups.
- A measure named as imperial (`UK pint`, `imperial pint`, `imp. pint`, `imperial fl oz`,
  `imperial quart`, `imperial gallon`) is imperial whatever the recipe's region.

Spellings come from one table that both the ingredient-line parser and the converter read, so the
two always agree on what a unit is. They match in any case, except `T` (tablespoon) and `t`
(teaspoon), where case is the meaning. Count units (`pinch`, `clove`, `can`, `sachet`, `stick`,
`knob` and others) scale and pluralise but never convert.

## Whose measures a recipe uses

A cup in a British recipe is not a cup in an American one, so before it converts anything the card
decides which region's measures the recipe means. It takes the first of these that answers:

1. **The recipe's locale.** Cooklang front matter `locale: en_GB`, or schema.org `inLanguage`
   (`"en-AU"`, or a Language whose `alternateName` is the code). The country part decides: GB, UK
   and IE are UK; AU is Australia; NZ is New Zealand; US and CA are US.
2. **Its source site.** `.uk` and `.ie` hosts are UK, `.au` Australian, `.nz` New Zealand. A short
   list of recipe sites on `.com` that use their own country's measures is known by name: BBC Good
   Food, Jamie Oliver, Nigella, Waitrose, olive, Great British Chefs, Delia Online, Tesco Real Food
   and Baking Mad (UK), RecipeTin Eats (Australia), Annabel Langbein and Nadia Lim (New Zealand).
3. **The setting** "Measures when a recipe doesn't say", US by default. When the card falls back to
   US this way it says the measures are assumed.

The system's language is never used: a reader in London cooking from an American site wants that
site's cups. The Measures menu overrides the choice for one recipe, and the note under the
ingredients says which measures are in use and why (`Measures: UK, 250 ml cups, 15 ml tablespoons
and imperial pints (568 ml), from the source site (bbcgoodfood.com).`). Convert keeps the locale,
so a converted recipe reads the same way.

In US mode, a regional cup, tablespoon or pint that differs from the US one by more than 2% is
converted to US measures (an Australian `1 tbsp` is `4 tsp`; a UK `1 pint` is `2½ cups`). Scaled
spoons climb the region's own ladder: half an Australian tablespoon is `2 tsp`, half a US one
`1½ tsp`.

**Ounces of a liquid.** A bare `oz` on water, milk, stock, beer, wine, juice, cream, oil, vinegar,
coffee, tea or spirits is read as a fluid ounce, as US recipes mean it (`12 oz beer` is `350 ml`).
On anything sold by weight, including cream cheese, sour cream, butter, cheese and chocolate, it
stays a weight (`8 oz cream cheese` is `225 g`).

## What scales

Scale multiplies amounts by ¼× to 4×, or by the factor the Servings field sets (6 for a recipe that
serves 4 is 1½×). Not every number in a recipe is an amount, and not every amount should follow the
factor exactly.

- **Ingredient amounts** scale, ranges at both ends (`2–3 tbsp` at 3× is `6–9 tbsp`). Two measures
  in one amount (`1 lb 2 oz`, `1 cup plus 2 tbsp`) scale as their total.
- **The author's equivalents** scale with the amount they restate: `1 cup (2 sticks) butter` at 2×
  is `2 cups (4 sticks)`. So do extra amounts in a note after `plus`, `or`, `about`, `another`,
  `additional` or `extra` (`1 cup water, plus 2 tbsp` at 2× is `plus ¼ cup`).
- **Sizes don't scale.** A size belongs to the thing, not the quantity: `1 9-inch pie` at 2× is
  `2 9-inch pies`, `2 (14 oz) cans` stay 14-ounce cans, `24 (2-inch) cookies` stay 2-inch.
- **Yields** scale their leading count only, and the noun follows the number (`Makes 1 loaf` at 2×
  is `Makes 2 loaves`). A yield that counts people (`Serves 4`, `serves four`, `4–6 servings`)
  scales in whole people, never fewer than one.
- **Pinches, dashes and smidgens** never go below one: there is no third of a pinch.
- **To taste** stays as written at every scale.
- **Things counted without a unit** (eggs, onions, lemons) go in halves, never none. The exact
  amount is kept for the tooltip when it was rounded (one egg at ⅔× is `½ egg`).
- **Cooklang fixed amounts** (`{=1%tsp}`) convert but never scale, as the Cooklang spec says.
- **Timers and durations** never scale or convert. A ranged timer starts at its low end.
- At 3× and above, a line under the ingredients names the salt, leavening and spices the recipe has
  and says they may not need the full amount. The tools described below all scale these
  linearly; the card does too, and says so.

## Rounding and display

A scaled or converted amount is shown in the measure a cook would reach for, rounded only as far
as stays close to the exact value.

**Metric amounts** pick g or kg, ml or L by size, in both directions (`1 kg` at ¼× is `250 g`;
`750 ml` at 2× is `1.5 L`). The number is rounded to the coarsest step of 1, 2, 2.5 or 5, at any
power of ten, that stays within 2.5% of the exact value: 236.6 ml is `240 ml`, 226.8 g is `225 g`,
166.7 g is `170 g`. A step of 2.5 is used only from 25 up, so a card never shows `57.5 g`. An amount
is never rounded to 0. A recipe written with decimal commas keeps them (`1,5 kg` at 3× is `4,5 kg`).
Metric keeps teaspoons and tablespoons, since metric kitchens use them too, and shows cups in ml.

**US amounts** are fractions within 5% of the exact value. The card tries the most readable
fraction first: halves, then quarters and thirds, then eighths. Tablespoons go only in halves and
thirds, teaspoons also in sixths. When no single measure fits within 5%, two do (`½ cup + 1 tbsp`,
`2 tbsp + 2 tsp`, `½ tsp + a pinch`), or a `scant` measure a tenth short. Among the measures that
fit, the card picks the handiest: `1 tbsp` at ⅔× is `2 tsp`, `1 tbsp` at 4× is `¼ cup`, and a count
of more than 3 tablespoons (and more again past 8) counts against a spoon measure. A range uses one
unit for both ends.

- **Weights in US:** under a pound, ounces; from a pound up, pounds in halves, quarters or thirds,
  else pounds and ounces (`500 g` is `1 lb 2 oz`). Grams under 14 (half an ounce) stay grams, since
  a saffron or yeast weight in fractions of an ounce helps nobody.
- **Very small amounts:** below ⅛ teaspoon there is no spoon, so the card shows `scant ⅛ tsp`,
  `pinch` (about 1/16 tsp) or `smidgen` (about 1/32 tsp). These three are the US measuring-spoon
  sets' convention, not a standard.
- **Plurals** follow the number shown, not the exact value (`250 ml` in US is `1 cup + 1 tbsp`, and
  never `1 cups`).

**Temperatures.** Oven temperatures follow the convention printed on ovens and in British and
European recipes rather than exact arithmetic: °C to the nearest 10 and °F to the nearest 25
(`350°F` is `180°C`, `425°F` is `220°C`, `190°C` is `375°F`). The card treats a temperature as an
oven's when its sentence says oven, preheat, bake, roast, broil, fan or gas. Other temperatures
(frying oil, sugar, a fridge) round to the nearest 5, or to 25 above 250°F. Signs count (`-18°C` is
`0°F`). A bare `F` or `C` counts only from 100 up, so `1 C milk` is still a cup.

**Gas marks** and old oven words get their temperature beside them when the text gives none:
`gas mark 4 (180°C)`. Each mark from 1 adds about 25°F; the card uses the UK table (¼ 110°C, ½ 120,
1 140, 2 150, 3 170, 4 180, 5 190, 6 200, 7 220, 8 230, 9 240, 10 260) and reads `moderate oven` as
180°C, `hot oven` as 220°C and so on.

**Pans and sizes** convert every dimension (`9x13-inch pan` is `23x33-cm pan`) in whole
centimetres from 4 cm up, as tins are sold, keeping the author's separator and hyphen. Inches go to
eighths within 5%.

## Grams for baking staples

Volume becomes weight only with a density, and the density of a cup of flour depends on how it was
filled. The card weighs cups only for baking staples and only in Metric, and shows the weight as an
estimate beside the amount as written: `240 g (2 cups) all-purpose flour`, `225 g (1 cup, 2
sticks) butter`. The note under the ingredients names what it weighed.

The figures are King Arthur Baking's ingredient weight chart, in grams per US cup, for about 30
staples: flours (all-purpose and bread 120 g, cake 120, whole wheat 113, almond 96, semolina 163),
sugars (granulated 198, packed brown 213, confectioners' 113, caster 190), butter (227 g a cup,
113 g a stick), syrups and honey, cocoa, oats, rice, nuts, chips, dried fruit, coconut, cheese and
crumbs. `src/density.ts` lists each figure with the chart row it comes from. A 250 ml cup weighs in
proportion (`1 cup flour` is `125 g` in Australia). Publishers disagree: a cup of all-purpose flour
is 120 g at King Arthur, 125 to 128 g in many US recipes and 142 g at America's Test Kitchen, which
is why these are labelled estimates.

Names match most specific first (`peanut butter` before `butter`, `almond flour` before `flour`).
Teaspoons and tablespoons are never weighed, and nor are sifted flour, cooked rice, steel-cut oats,
fresh breadcrumbs or liquids. When the author gives a weight (`1 cup (120 g) flour`), the card shows
theirs.

## How other recipe tools approach this

Background on the choices above, from each project's code or documentation as of December 2026.

- **cooklang-rs**, the Cooklang project's reference parser, defines units in a `units.toml` file:
  US customary sizes matching NIST's, SI prefixes expanded from one entry (ml, cl, dl, l), a "best
  unit" per system chosen by magnitude, and per-unit fraction limits (tablespoons in thirds,
  teaspoons in eighths). Scaling multiplies structured quantities; `servings` scales to a whole
  number and a yield like `1000%g` scales as an amount. Temperatures convert exactly (`180 °C` is
  `356 °F`). It reads a `locale` metadata key, but its bundled units are US only.
  <https://github.com/cooklang/cooklang-rs>
- **Mealie** converts between US and metric in the browser. Metric amounts move between g and kg,
  ml and L by size and round to a 1-2-5 step within 2.5%; fractions are accepted within 5%, or the
  next smaller unit is tried. It never turns volume into weight ("that needs a density per food"),
  and stores the reader's chosen system per browser rather than guessing it from the locale.
  <https://github.com/mealie-recipes/mealie>
- **Tandoor** keeps units in a database with US and imperial base units side by side
  (`imperial_pint`, `imperial_tbsp`), and supports food-specific conversions, so a pinch of a given
  food can become teaspoons and then grams. <https://github.com/TandoorRecipes/recipes>
- **Paprika** scales a recipe to a chosen serving size and converts between US and metric measures.
  User reports suggest it doesn't convert volume to weight; this isn't documented officially.
  <https://www.paprikaapp.com/>
- **NYT Cooking** has a metric mode that shows grams and litres but keeps teaspoons and
  tablespoons, and a recipe-scaling feature (NYT Help Center, "Metric Conversion" and "Recipe
  Scaling").
- **America's Test Kitchen** and NYT print both systems in many recipes; the card's rule of
  showing the author's own figure when a pair is given follows that practice. America's Test
  Kitchen weighs a cup of all-purpose flour at 5 oz (142 g).

## Sources

- NIST, Metric kitchen cooking measurement equivalencies:
  <https://www.nist.gov/pml/owm/metric-si/metric-kitchen/metric-kitchen-cooking-measurement-equivalencies>
- NIST Handbook 44, Appendix C, General Tables of Units of Measurement:
  <https://www.nist.gov/pml/owm/nist-handbook-44-current-edition>
- 21 CFR 101.9(b)(5)(viii), household measures for US nutrition labelling:
  <https://www.ecfr.gov/current/title-21/chapter-I/subchapter-B/part-101/subpart-A/section-101.9>
- UK Weights and Measures Act 1985, Schedule 1: <https://www.legislation.gov.uk/ukpga/1985/72/schedule/1>
- Cup and tablespoon sizes by country: <https://en.wikipedia.org/wiki/Cup_(unit)>,
  <https://en.wikipedia.org/wiki/Tablespoon>
- Gas marks: <https://en.wikipedia.org/wiki/Gas_mark>; oven temperature conversions (Which?):
  <https://www.which.co.uk/reviews/built-in-ovens/article/oven-temperature-conversion-table-aA5Ol9b157On>
- King Arthur Baking, ingredient weight chart: <https://www.kingarthurbaking.com/learn/ingredient-weight-chart>
- America's Test Kitchen, Metric Unit Conversions:
  <https://support.americastestkitchen.com/hc/en-us/articles/20710062075419-Metric-Unit-Conversions>
- NYT Cooking Help Center, Metric Conversion:
  <https://thenewyorktimeshelpcenter.helpjuice.com/30493300086164-Metric-Conversion>; Recipe
  Scaling: <https://thenewyorktimeshelpcenter.helpjuice.com/360011047512-New-York-Times-Cooking/recipe-scaling>
- cooklang-rs: <https://github.com/cooklang/cooklang-rs>; Mealie:
  <https://github.com/mealie-recipes/mealie>; Tandoor: <https://github.com/TandoorRecipes/recipes>
