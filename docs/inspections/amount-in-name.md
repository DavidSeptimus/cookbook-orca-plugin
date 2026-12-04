# Amount in the name

`amount-in-name`

Part of an amount sitting between the `@` and the name.

Flags an ingredient whose name starts with `(`, `/` or `-` and a digit, as a converter leaves it: `@(250g) milk{1%cup}`, `@/4 cup sugar{1}`.

## Why it matters

The pieces of the amount become part of the name, so they don't scale and the ingredient has an odd name everywhere.

## Flagged

```cooklang
Add @(250g) milk{1%cup}.
```

```cooklang
Add @/4 cup sugar{1}.
```

## Not flagged

```cooklang
Add @milk{1%cup}(250 g).
```

## Quick fix

No quick fix. The amount is split around the `@`, and part of it may be missing.

## Meanwhile

The card shows the name as written.
