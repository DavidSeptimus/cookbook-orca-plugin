# Amount with +

`compound-amount`

Two amounts joined by `+` in one pair of braces.

Flags `{3/4%cup + 1%tbsp}` or `{1+3/4%cup}`.

## Why it matters

Other Cooklang apps read one amount, "3/4" of a unit called "cup + 1%tbsp", which doesn't scale or convert.

## Flagged

```cooklang
Add @sugar{3/4%cup + 1%tbsp}.
```

## Not flagged

```cooklang
Add @sugar{3/4%cup}, then @sugar{1%tbsp} more.
```

## Quick fix

No quick fix. Cooklang has one amount per mention; writing two means changing the sentence around them.

## Meanwhile

The card adds the parts up as it does for two mentions of one ingredient: "¾ cup + 1 tbsp", each part scaled and converted.
