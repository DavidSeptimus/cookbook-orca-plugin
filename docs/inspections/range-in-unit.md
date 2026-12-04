# Range in the unit

`range-in-unit`

The high end of a range written in the unit.

Flags `{1%to 2 cloves}` or `{1%- 2 cloves}`.

## Why it matters

Other Cooklang apps read the unit as "to 2 cloves". Cooklang writes the range in the amount: `{1-2%cloves}`.

## Flagged

```cooklang
Add @garlic{1%to 2 cloves}.
```

## Not flagged

```cooklang
Add @garlic{1-2%cloves}.
```

## Quick fix

No quick fix. The words after the second number may not all be the unit (`{1%to 2 large cloves}`). The message names the likely amount.

## Meanwhile

The card reads "1–2 cloves".
