# Cookware with an amount

`cookware-amount`

Cookware braces holding something other than a count.

Flags `#oven{375°F}` or `#pan{10 inch}`: anything but a whole number or a word like "two".

## Why it matters

Cookware braces hold how many. Other apps show "375°F" as the number of ovens.

## Flagged

```cooklang
Preheat the #oven{375°F}.
```

## Not flagged

```cooklang
Preheat the #oven{} to 375°F.
```

```cooklang
Use #ramekins{4}.
```

## Quick fix

No quick fix. The text belongs somewhere in the sentence, and only the author knows where.

## Meanwhile

The card shows the text as the count.
