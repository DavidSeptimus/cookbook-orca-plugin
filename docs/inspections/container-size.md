# Container size in the unit

`container-size`

A container's size written as a second unit.

Flags two `%` in an amount, as in `{15%oz%can}`, `{15%oz%can%}` or `{2%15%oz%can}`.

## Why it matters

Other Cooklang apps read the unit as "oz%can", so scaling to 2× gives "30 oz%can": a bigger can rather than two cans. The size isn't meant to scale; the number of cans is.

## Flagged

```cooklang
Add @beans{15%oz%can}(drained).
```

```cooklang
Add @tomatoes{2%14%oz%can}.
```

## Not flagged

```cooklang
Add @beans{1%can}(15 oz, drained).
```

```cooklang
Add @cream{1%cup|240%ml}.
```

## Quick fix

```cooklang
Add @beans{15%oz%can}(drained) and @tomatoes{2%14%oz%can}.
```

becomes

```cooklang
Add @beans{1%can}(15 oz, drained) and @tomatoes{2%cans}(14 oz).
```

## Meanwhile

The card reads cans of 15 oz, the way a line like "2 (15 oz) cans" reads: scaling changes how many cans, never their size, which shows as "425 g" under Metric. The fix puts the count in the amount and the size first in the note, keeping a note that was there. A size in the unit that isn't a container's is flagged without a fix.
