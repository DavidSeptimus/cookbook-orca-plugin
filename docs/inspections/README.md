# Markup problems

The Cooklang the plugin flags: markup that reads, but not the way its author meant. Edit underlines
each one, and offers a quick fix where the rewrite is certain; a fix is applied only when you ask.
Flagging a problem changes nothing the card shows, and the card already reads the commonest as meant.
The kinds come from a survey of 1,301 recipes converted from the web.

Each page has the id the plugin uses (`src/formats/cooklang/issues.ts`), what it detects, why it
matters, examples, the quick fix and how the plugin reads it meanwhile.

| Problem | Id | What it is | Quick fix |
| --- | --- | --- | --- |
| [Range outside the timer](timer-range.md) | `timer-range` | A number before a timer that was meant as the low end of its range. | Yes |
| [Range outside the amount](amount-range.md) | `amount-range` | A number before an ingredient that was meant as the low end of its amount. | No |
| [Optional written in the name](optional-name.md) | `optional-name` | "optional" written into an ingredient's name or amount instead of the `?` modifier. | Yes |
| [Note in the name](note-in-name.md) | `note-in-name` | Parentheses inside an ingredient's name. | No |
| [Comma in the name](comma-name.md) | `comma-name` | A comma inside an ingredient's name. | No |
| [Timer without ~](missing-tilde.md) | `missing-tilde` | Timer markup written without its `~`. | Yes |
| [Temperature in braces](temperature.md) | `temperature` | A temperature written in amount braces. | Yes |
| [Braces without @, # or ~](bare-braces.md) | `bare-braces` | Braces with no sigil before them. | No |
| [Note in the unit](note-in-unit.md) | `note-in-unit` | A note written inside the amount, after the unit. | Yes |
| [Range in the unit](range-in-unit.md) | `range-in-unit` | The high end of a range written in the unit. | No |
| [Container size in the unit](container-size.md) | `container-size` | A container's size written as a second unit. | Yes |
| [Amount with +](compound-amount.md) | `compound-amount` | Two amounts joined by `+` in one pair of braces. | No |
| [Amount the card can’t read](amount-typo.md) | `amount-typo` | An amount with a small slip that stops it scaling or timing. | No |
| [Cookware with an amount](cookware-amount.md) | `cookware-amount` | Cookware braces holding something other than a count. | No |
| [Doubled markup](doubled-markup.md) | `doubled-markup` | Markup written twice. | Yes |
| [Timer closed with )](timer-paren.md) | `timer-paren` | A timer closed with a parenthesis instead of a brace. | Yes |
| [Brace without a partner](stray-brace.md) | `stray-brace` | A `}` with no `{`, or a `{` inside an amount. | No |
| [Amount in the name](amount-in-name.md) | `amount-in-name` | Part of an amount sitting between the `@` and the name. | No |
| [Note without braces](note-without-braces.md) | `note-without-braces` | A note in parentheses right after an ingredient with no braces. | No |
| [-- used as a dash](dash-comment.md) | `dash-comment` | `--` in the middle of a sentence, meant as a dash. | Yes |
| [-- used for a heading](comment-heading.md) | `comment-heading` | A comment line that reads like a section heading. | Yes |
| [Heading written as a step](heading-step.md) | `heading-step` | A one-line step ending in a colon, with no markup. | Yes |
| [Tip written as a step](tip-step.md) | `tip-step` | A step that starts with `Tip:`, `Note:` or `Variation:`. | Yes |
| [Ingredient list as one step](ingredient-list-step.md) | `ingredient-list-step` | An ingredient list written as one paragraph, one mention per line. | No |
| [HTML entity](html-entity.md) | `html-entity` | An HTML entity a converter left in the text. | Yes |
| [Zero-width space](zero-width.md) | `zero-width` | An invisible zero-width space or joiner in a step. | No |
| [Front matter below the top](stray-front-matter.md) | `stray-front-matter` | A second front matter block further down the file. | No |
| [Markup in metadata](meta-markup.md) | `meta-markup` | Cooklang markup in a metadata value. | No |
| [Placeholder in metadata](meta-placeholder.md) | `meta-placeholder` | A converter's placeholder as a metadata value. | No |
