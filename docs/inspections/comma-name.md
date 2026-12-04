# Comma in the name

`comma-name`

A comma inside an ingredient's name.

Flags an ingredient mention with braces whose name contains a comma.

## Why it matters

Everything up to the `{` is the name, so "butter, melted" is its own ingredient in the list and in other Cooklang apps. A note goes after the amount: `@butter{1%tbsp}(melted)`.

## Flagged

```cooklang
Add @butter, melted{1%tbsp}.
```

## Not flagged

```cooklang
Add @butter{1%tbsp}(melted).
```

```cooklang
Add salt, to taste.
```

## Quick fix

No quick fix. What follows the comma can be a note, a second ingredient or part of the name, so the rewrite isn't certain. The message shows where a note would go.

## Meanwhile

The card keeps the whole name, comma included.
