# Markup in metadata

`meta-markup`

Cooklang markup in a metadata value.

Flags an ingredient, cookware or timer, or braces with `%`, in a front matter or `>>` value.

## Why it matters

Metadata is plain text, so other apps show the markup as written: "4 to ~{5%minutes}".

## Flagged

```cooklang
---
title: Toast
cook time: 4 to ~{5%minutes}
---

Toast @bread{2%slices}.
```

## Not flagged

```cooklang
---
title: Toast
cook time: 4 to 5 minutes
---

Toast @bread{2%slices}.
```

## Quick fix

No quick fix. Metadata is free text, and how it should read ("4 to 5 minutes", "4–5 min") is the author's choice.

## Meanwhile

The card shows timer markup as its words ("4 to 5 minutes"); other markup shows as written.
