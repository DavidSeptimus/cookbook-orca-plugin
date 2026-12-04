# HTML entity

`html-entity`

An HTML entity a converter left in the text.

Flags `&amp;`, `&#8217;`, `&#x2019;`, `&nbsp;` and the like, in steps, notes and metadata.

## Why it matters

Other Cooklang apps show the entity as written, and read `&#8217;` as the cookware `#8217`.

## Flagged

```cooklang
Salt &amp; pepper, Mom&#8217;s way.
```

## Not flagged

```cooklang
Salt & pepper, Mom’s way.
```

## Quick fix

```cooklang
Salt &amp; pepper, Mom&#8217;s way.
```

becomes

```cooklang
Salt & pepper, Mom’s way.
```

## Meanwhile

The card shows the character it stands for. An entity that would become markup, such as `&#64;` (`@`), is flagged without a fix.
