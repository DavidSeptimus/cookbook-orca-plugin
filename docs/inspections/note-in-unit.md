# Note in the unit

`note-in-unit`

A note written inside the amount, after the unit.

Flags `{2%cups (250 g)}` or `{1%cup, divided}`: parentheses or a comma after the unit.

## Why it matters

Other Cooklang apps, cooklang-rs among them, read the unit as "cups (250 g)", which neither converts nor scales.

## Flagged

```cooklang
Add @flour{2%cups (250 g)}.
```

```cooklang
Add @oil{1%cup, divided}.
```

## Not flagged

```cooklang
Add @flour{2%cups}(250 g).
```

```cooklang
Add @oil{1%cup}(divided).
```

## Quick fix

```cooklang
Add @flour{2%cups (250 g)}.
```

becomes

```cooklang
Add @flour{2%cups}(250 g).
```

## Meanwhile

The card reads 2 cups with the note "250 g", and scales the note with the amount (`{1%tbsp (15 g)}` at 2× is "2 tbsp (30 g)"). When the mention already has a note, the problem has no quick fix, since there would be two.
