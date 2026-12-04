# Timer closed with )

`timer-paren`

A timer closed with a parenthesis instead of a brace.

Flags `~{20%minutes)`.

## Why it matters

Without its `}` the timer isn't markup at all, so no Cooklang app reads it, and its text shows as written.

## Flagged

```cooklang
Bake ~{20%minutes) until set.
```

## Not flagged

```cooklang
Bake ~{20%minutes} until set.
```

## Quick fix

```cooklang
Bake ~{20%minutes) until set.
```

becomes

```cooklang
Bake ~{20%minutes} until set.
```

## Meanwhile

The card shows the text as written, with no timer.
