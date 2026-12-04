# Range outside the timer

`timer-range`

A number before a timer that was meant as the low end of its range.

Flags a number and `to`, `-` or `between … and` written before a timer, where the timer holds only the high end.

## Why it matters

Cooklang writes a range inside the braces, `~{25-30%minutes}`. Other Cooklang apps, cooklang-rs among them, read a timer of 30 minutes with "25 to" as plain words, so their countdown starts from the wrong end.

## Flagged

```cooklang
Bake for 25 to ~{30%minutes}, until golden.
```

```cooklang
Simmer between 2 and ~{3%hours}.
```

## Not flagged

```cooklang
Bake for ~{25-30%minutes}, until golden.
```

```cooklang
Fry 3 eggs for ~{4%minutes}.
```

```cooklang
Cook 10 to ~{2%minutes} more.
```

## Quick fix

```cooklang
Bake for 25 to ~{30%minutes}, until golden.
```

becomes

```cooklang
Bake for ~{25-30%minutes}, until golden.
```

## Meanwhile

The card shows one range, "25–30 minutes", and its timer counts down from the low end, as a range timer does. It doesn't when the first number isn't the smaller one.
