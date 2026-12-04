# Amount the card can’t read

`amount-typo`

An amount with a small slip that stops it scaling or timing.

Flags a letter for a number (`{l%gal}`), no `%` between number and unit (`{1pinch}`, `~{10 minutes}`), or nothing after the `%` (`{1/4%}`, `{15%oz%}`).

## Why it matters

In the card and in cooklang-rs these amounts stay text, so they don't scale or convert, and a timer without its `%` has no countdown. With nothing after the `%`, the unit is lost.

## Flagged

```cooklang
Add @milk{l%gal}.
```

```cooklang
Add @salt{1pinch}.
```

```cooklang
Wait ~{10 minutes}.
```

```cooklang
Add @pepper{1/4%}.
```

## Not flagged

```cooklang
Add @milk{1%gal} and @salt{1%pinch}.
```

```cooklang
Wait ~{10%minutes}.
```

## Quick fix

No quick fix. Each is a guess at a typo (an `l` could be a `1` or a stray letter). The message names the likely reading.

## Meanwhile

The card shows the amount as written. A `%` after the unit, `{15%oz%}`, is dropped.
