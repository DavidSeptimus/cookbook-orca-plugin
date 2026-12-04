# Ingredient list as one step

`ingredient-list-step`

An ingredient list written as one paragraph, one mention per line.

Flags a paragraph of three or more lines where every line, or all but one, starts with `@`.

## Why it matters

Cooklang has no ingredient list; one paragraph is one step, so the list shows as a single step of names and amounts.

## Flagged

```cooklang
@flour{2%cups}
@sugar{1%cup}
@salt{1%pinch}
```

## Not flagged

```cooklang
Whisk the @flour{2%cups},
the @sugar{1%cup} and
a pinch of @salt{}.
```

## Quick fix

No quick fix. The mentions belong in the steps that use them, which only the author can say.

## Meanwhile

The card shows one step, and the ingredients are in the list as usual.
