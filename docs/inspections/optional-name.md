# Optional written in the name

`optional-name`

"optional" written into an ingredient's name or amount instead of the `?` modifier.

Flags `(optional)` or `, optional` inside a braced name, or `{optional}` as the whole amount.

## Why it matters

Cooklang marks an optional ingredient with `@?`. Without it, other apps list "almond butter (optional)" as a separate ingredient from "almond butter", and `{optional}` is read as an amount that can't scale.

## Flagged

```cooklang
Add @almond butter (optional){1.5%tsp}.
```

```cooklang
Top with @ice cream{optional}.
```

## Not flagged

```cooklang
Add @?almond butter{1.5%tsp}.
```

```cooklang
Add @chilli{1}(optional, for heat).
```

## Quick fix

```cooklang
Add @almond butter (optional){1.5%tsp}.
```

becomes

```cooklang
Add @?almond butter{1.5%tsp}.
```

## Meanwhile

The card reads the name and amount as written: "almond butter (optional)", and "optional" as the amount.
