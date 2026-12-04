# Note without braces

`note-without-braces`

A note in parentheses right after an ingredient with no braces.

Flags `@salt(to taste)`.

## Why it matters

The spec puts a note after braces: `@salt{}(to taste)`. cooklang-rs reads this one as a note anyway, but the card and apps that follow the spec show "(to taste)" as plain text, and the ingredient list has no note.

## Flagged

```cooklang
Season with @salt(to taste).
```

## Not flagged

```cooklang
Season with @salt{}(to taste).
```

```cooklang
Season with @salt (to taste).
```

## Quick fix

No quick fix. A name without braces ends after one word, so the intended name might be longer (`@sea salt(to taste)`).

## Meanwhile

The card reads the ingredient "salt" and shows "(to taste)" as plain text.
