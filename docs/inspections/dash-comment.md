# -- used as a dash

`dash-comment`

`--` in the middle of a sentence, meant as a dash.

Flags `--` after words on the same line and followed by lowercase prose, when the sentence before it hasn't ended.

## Why it matters

`--` starts a comment, so the rest of the line is hidden, in the card and in every Cooklang app.

## Flagged

```cooklang
Fold in the flour -- it will look lumpy.
```

## Not flagged

```cooklang
Fold in the flour — it will look lumpy.
```

```cooklang
Fold in the flour. -- check the oven now
```

```cooklang
-- a comment line
```

## Quick fix

```cooklang
Fold in the flour -- it will look lumpy.
```

becomes

```cooklang
Fold in the flour — it will look lumpy.
```

## Meanwhile

The card follows the spec: the rest of the line is a comment and doesn't show.
