# Front matter below the top

`stray-front-matter`

A second front matter block further down the file.

Flags a pair of `---` lines below the top with `key: value` lines between them.

## Why it matters

Front matter works only at the top of the file. Below it, `---` is a comment and the lines between are steps, so "servings: 2" shows as a step.

## Flagged

```cooklang
---
title: Toast
---

Toast the bread.

---
servings: 2
---
```

## Not flagged

```cooklang
---
title: Toast
servings: 2
---

Toast the bread.
```

## Quick fix

No quick fix. Moving the keys to the top could clash with keys already there.

## Meanwhile

The card reads it the way cooklang-rs does: the `---` lines as comments and the rest as steps.
