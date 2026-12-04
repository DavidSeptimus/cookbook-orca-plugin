# -- used for a heading

`comment-heading`

A comment line that reads like a section heading.

Flags a line `-- Pastry Cream`: a short title in Title Case or capitals after `--`.

## Why it matters

It's a comment, so the heading is hidden. Cooklang writes a section as `= Pastry Cream`.

## Flagged

```cooklang
-- Pastry Cream

Whisk @milk{1%cup} and @sugar{50%g}.
```

## Not flagged

```cooklang
= Pastry Cream

Whisk @milk{1%cup} and @sugar{50%g}.
```

```cooklang
-- adapted from a friend's notes
```

## Quick fix

```cooklang
-- Pastry Cream

Whisk @milk{1%cup}.
```

becomes

```cooklang
= Pastry Cream

Whisk @milk{1%cup}.
```

## Meanwhile

The card hides it, as a comment.
