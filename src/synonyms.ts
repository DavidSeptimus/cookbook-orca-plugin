/**
 * Ingredient names that mean the same thing: US and UK words, and alternate names. Archive search
 * treats every name in a group as a match for every other, in both directions, in titles,
 * categories and ingredients. Write names in the singular, lowercase, without accents; plurals
 * (`prawns`, `spring onions`) match on their own. A name can be several words; typed together
 * in the search box, its words must appear together in the recipe (`spring onion` never finds
 * `onion` on its own).
 *
 * `not` lists longer names that contain one of the group's names but mean something else: there,
 * the synonym doesn't match. `cilantro` finds `coriander` (the leaves, as the UK says it) but not
 * `ground coriander` or `coriander seeds`. Typed in the search box, a `not` name matches only
 * itself.
 *
 * Leave out names that mean different things on either side of the Atlantic: UK tomato purée is
 * US tomato paste, but US tomato puree is closer to passata; US corn flour is fine cornmeal, not
 * cornflour; red pepper is a bell pepper or chilli flakes.
 *
 * To add one, add a group, or a name to the group it belongs in.
 */
export type SynonymGroup = { names: readonly string[]; not?: readonly string[] }

export const SYNONYMS: readonly SynonymGroup[] = [
  { names: ['chickpea', 'garbanzo', 'garbanzo bean'] },
  { names: ['cilantro', 'coriander', 'fresh coriander', 'coriander leaf'], not: ['ground coriander', 'coriander seed', 'coriander powder'] },
  { names: ['scallion', 'spring onion', 'green onion'] },
  { names: ['zucchini', 'courgette'] },
  { names: ['eggplant', 'aubergine'] },
  { names: ['bell pepper', 'capsicum', 'sweet pepper'] },
  { names: ['arugula', 'rocket'] },
  { names: ["confectioners' sugar", 'powdered sugar', 'icing sugar'] },
  { names: ['caster sugar', 'superfine sugar'] },
  { names: ['cornstarch', 'corn starch', 'cornflour'] },
  { names: ['heavy cream', 'double cream', 'heavy whipping cream'] },
  { names: ['light cream', 'single cream'] },
  { names: ['all-purpose flour', 'plain flour'] },
  { names: ['self-rising flour', 'self-raising flour'] },
  { names: ['whole wheat flour', 'wholemeal flour'] },
  { names: ['bread flour', 'strong flour', 'strong white flour'] },
  { names: ['baking soda', 'bicarbonate of soda', 'bicarb', 'sodium bicarbonate'] },
  { names: ['shrimp', 'prawn'], not: ['shrimp paste', 'prawn paste', 'prawn cracker', 'shrimp cracker', 'shrimp chip'] },
  { names: ['ground beef', 'minced beef', 'beef mince'] },
  { names: ['ground pork', 'minced pork', 'pork mince'] },
  { names: ['ground lamb', 'minced lamb', 'lamb mince'] },
  { names: ['snow pea', 'mangetout'] },
  { names: ['beet', 'beetroot'] },
  { names: ['rutabaga', 'swede'] },
  { names: ['fava bean', 'broad bean'] },
  { names: ['navy bean', 'haricot bean'] },
  { names: ['romaine', 'cos lettuce'] },
  { names: ['yogurt', 'yoghurt'] },
  { names: ['chili', 'chilli'] }
]
