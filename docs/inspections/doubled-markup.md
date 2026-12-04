# Doubled markup

`doubled-markup`

Markup written twice.

Flags two `~` before a timer (`~~{3%minutes}`), a second `{}` after a mention (`@salt{1%tsp}{}`), or a sigil on each word of one name (`#mixing #bowl{}{}`).

## Why it matters

Other Cooklang apps show the extra `~` or `{}`, and read `#mixing #bowl` as two pieces of cookware.

## Flagged

```cooklang
Wait ~~{3%minutes}.
```

```cooklang
Add @salt{1%tsp}{}.
```

```cooklang
Use a #mixing #bowl{}{}.
```

## Not flagged

```cooklang
Wait ~{3%minutes}.
```

```cooklang
Use a #mixing bowl{}.
```

## Quick fix

```cooklang
Wait ~~{3%minutes}. Add @salt{1%tsp}{} to a #mixing #bowl{}{}.
```

becomes

```cooklang
Wait ~{3%minutes}. Add @salt{1%tsp} to a #mixing bowl{}.
```

## Meanwhile

The card hides the extra `~` and `{}`. `#mixing #bowl` is still two pieces of cookware.
