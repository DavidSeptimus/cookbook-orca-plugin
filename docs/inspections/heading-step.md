# Heading written as a step

`heading-step`

A one-line step ending in a colon, with no markup.

Flags a paragraph that is one short line ending in `:`, such as `FOR THE GLAZE:` (not `Tips:` or `Notes:`).

## Why it matters

It reads as a numbered step with nothing to do. Cooklang writes a section as `= For the glaze`.

## Flagged

```cooklang
FOR THE GLAZE:

Whisk @sugar{1%cup} and @milk{2%tbsp}.
```

## Not flagged

```cooklang
= For the glaze

Whisk @sugar{1%cup} and @milk{2%tbsp}.
```

```cooklang
For the glaze: whisk @sugar{1%cup}.
```

## Quick fix

```cooklang
FOR THE GLAZE:

Whisk @sugar{1%cup}.
```

becomes

```cooklang
= FOR THE GLAZE

Whisk @sugar{1%cup}.
```

## Meanwhile

The card shows it as a numbered step.
