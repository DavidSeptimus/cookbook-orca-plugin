# Range outside the amount

`amount-range`

A number before an ingredient that was meant as the low end of its amount.

Flags a number and `to` or `-` written right before an ingredient mention whose amount is a plain number.

## Why it matters

The amount is only the high end, so scaling and conversion change it while the low end stays as written in the sentence.

## Flagged

```cooklang
Add 1 to @milk{2%tbsp} if the dough is dry.
```

## Not flagged

```cooklang
Add @milk{1-2%tbsp} if the dough is dry.
```

```cooklang
Add @milk{2%tbsp}, then 1 more.
```

## Quick fix

No quick fix. The number before the mention could belong to the sentence ("divide into 4 to @serve…"), so the rewrite isn't certain. The message names the likely amount, `@milk{1-2%tbsp}`.

## Meanwhile

The amount is the high end only; the low end stays a word in the sentence.
