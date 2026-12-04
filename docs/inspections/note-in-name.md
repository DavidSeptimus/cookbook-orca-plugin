# Note in the name

`note-in-name`

Parentheses inside an ingredient's name.

Flags an ingredient mention with braces whose name contains `( … )`.

## Why it matters

The parentheses become part of the name, so "tomatoes (chopped)" and "tomatoes" are two ingredients in the list, in search and in other Cooklang apps. A note goes after the amount: `@tomatoes{2}(chopped)`.

## Flagged

```cooklang
Add @tomatoes (chopped){2}.
```

## Not flagged

```cooklang
Add @tomatoes{2}(chopped).
```

```cooklang
Add a #pan (large){}.
```

## Quick fix

No quick fix. The parentheses may hold a note, a size or an alternative (`@cheese (or tofu){100%g}`), and only a note belongs after the amount. The message shows where a note would go.

## Meanwhile

The card keeps the whole name, parentheses included, as cooklang-rs does.
