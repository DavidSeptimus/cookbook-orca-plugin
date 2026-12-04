# Tip written as a step

`tip-step`

A step that starts with `Tip:`, `Note:` or `Variation:`.

Flags a paragraph starting with one of those words and a colon.

## Why it matters

It reads as a numbered step. Cooklang writes a note with `>`.

## Flagged

```cooklang
Tip: chill the dough first.
```

```cooklang
Note: use @butter{} at room temperature.
```

## Not flagged

```cooklang
> Tip: chill the dough first.
```

```cooklang
Chill the dough first.
```

## Quick fix

```cooklang
Tip: chill the dough first.
```

becomes

```cooklang
> Tip: chill the dough first.
```

## Meanwhile

The card shows it as a numbered step. The quick fix is offered only when the step has no markup, since a note shows its markup as written.
