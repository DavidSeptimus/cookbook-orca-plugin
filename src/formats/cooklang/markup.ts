/** Small pieces of Cooklang written out: mentions, notes and YAML scalars. Edits and whole-recipe writes share them. */

import type { IngredientValue } from '../../model'

/** A name of one word can go bare (`@salt`); anything else needs braces (`@olive oil{}`). */
export function needsBraces(name: string): boolean {
  return !/^[\p{L}\p{M}\p{N}_]+$/u.test(name)
}

export function amountText(fixed: boolean, quantity: string, unit: string): string {
  return `${fixed ? '=' : ''}${quantity}${unit ? `%${unit}` : ''}`
}

/** `@name{qty%unit}(note)`, written the way the spec shows it. */
export function ingredientMarkup(value: IngredientValue, modifiers = '', fixed = false): string {
  const name = value.name.trim()
  const quantity = value.quantity.trim()
  const unit = value.unit.trim()
  const note = value.note.trim()
  const braces = quantity || unit || note || fixed || needsBraces(name) ? `{${amountText(fixed && !!quantity, quantity, unit)}}` : ''
  return `@${modifiers}${name}${braces}${note ? `(${note})` : ''}`
}

/** A YAML value on one line, quoted when YAML would read it as something else. */
export function yamlScalar(value: string): string {
  const v = value.trim()
  if (
    v === '' ||
    /[\r\n]/.test(v) ||
    /^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(v) ||
    /:\s|\s#|:$/.test(v) ||
    /^(true|false|yes|no|null|~)$/i.test(v)
  ) {
    return JSON.stringify(v)
  }
  return v
}

export function noteMarkup(text: string, eol: string): string {
  return text
    .trim()
    .split(/\r\n|\n|\r/)
    .map((line) => (line.trim() ? `> ${line.trim()}` : '>'))
    .join(eol)
}
