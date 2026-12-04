# Brace without a partner

`stray-brace`

A `}` with no `{`, or a `{` inside an amount.

Flags a lone `}` outside any mention, or `{` inside a mention's braces (`@rice{1{2%cups}`).

## Why it matters

A lone `}` shows as written. Inside an amount, the amount ends at the first `}`, so `{1{2%cups}` reads "1{2" cups, which doesn't scale.

## Flagged

```cooklang
Stir } well.
```

```cooklang
Add @rice{1{2%cups}.
```

## Not flagged

```cooklang
Add @rice{2%cups}.
```

## Quick fix

No quick fix. Either brace could be the mistake.

## Meanwhile

The card reads it the way cooklang-rs does: a lone brace as written, and the amount to the first `}`.
