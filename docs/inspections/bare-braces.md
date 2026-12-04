# Braces without @, # or ~

`bare-braces`

Braces with no sigil before them.

Flags a closed `{ … }` on one line, outside any mention, that isn't a timer or a temperature.

## Why it matters

Braces only mean something after `@`, `#` or `~`. Here every Cooklang app shows them as written.

## Flagged

```cooklang
Stir in {the sauce} and serve.
```

## Not flagged

```cooklang
Stir in @sauce{} and serve.
```

```cooklang
Stir in @sauce{
```

## Quick fix

No quick fix. It could be an ingredient, cookware or plain words; only the author knows.

## Meanwhile

The card shows the braces as written. An unclosed `{` is left alone, since it is usually still being typed.
