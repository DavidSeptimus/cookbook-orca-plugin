# Placeholder in metadata

`meta-placeholder`

A converter's placeholder as a metadata value.

Flags a value starting with `None`, `null`, `NaN` or `undefined`.

## Why it matters

The value was missing when the recipe was converted, and the placeholder shows as if it were the source or author.

## Flagged

```cooklang
---
title: Toast
source: None
---

Toast the bread.
```

## Not flagged

```cooklang
---
title: Toast
---

Toast the bread.
```

## Quick fix

No quick fix. The value is missing, not misspelled: delete the line or fill it in.

## Meanwhile

The card shows the placeholder as written.
