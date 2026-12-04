# Timer without ~

`missing-tilde`

Timer markup written without its `~`.

Flags `{10%minutes}` with no `@`, `#` or `~` before it, or `10%minutes` in the prose.

## Why it matters

A timer starts with `~`. Other Cooklang apps show `{10%minutes}` with its braces and percent sign, and offer no timer.

## Flagged

```cooklang
Simmer {10%minutes}, then stir.
```

```cooklang
Rest 5%minutes before slicing.
```

## Not flagged

```cooklang
Simmer ~{10%minutes}, then stir.
```

```cooklang
Use a 5% brine.
```

## Quick fix

```cooklang
Simmer {10%minutes}, then stir.
```

becomes

```cooklang
Simmer ~{10%minutes}, then stir.
```

## Meanwhile

The card reads "10 minutes", a duration like any other in the text.
