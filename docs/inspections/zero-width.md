# Zero-width space

`zero-width`

An invisible zero-width space or joiner in a step.

Flags the characters U+200B, U+200C, U+200D and U+2060 anywhere outside a comment. The flagged example has one between "well" and "together".

## Why it matters

It can't be seen but joins the words around it, so they show run together and search doesn't find them.

## Flagged

```cooklang
Mix well​together.
```

## Not flagged

```cooklang
Mix well together.
```

## Quick fix

No quick fix. It may stand for a space or for nothing.

## Meanwhile

The card keeps the character, so the words show run together.
