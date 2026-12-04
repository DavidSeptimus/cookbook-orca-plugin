# Temperature in braces

`temperature`

A temperature written in amount braces.

Flags `{200%°C}` or `{350%degrees F}` with nothing before the braces.

## Why it matters

Cooklang has no temperature markup; braces need `@`, `#` or `~`. Other Cooklang apps show the braces and percent sign as written.

## Flagged

```cooklang
Heat the oven to {200%°C}.
```

## Not flagged

```cooklang
Heat the oven to 200°C.
```

## Quick fix

```cooklang
Heat the oven to {200%°C}.
```

becomes

```cooklang
Heat the oven to 200°C.
```

## Meanwhile

The card reads "200°C", and converts it with the Units setting.
