/** Quiet, greyed shades, so a marked page still reads as a page. Their colours are in src/index.css (`.hl-…`). */
export const HIGHLIGHTS = [
  ['sand', 'Sand'],
  ['stone', 'Stone'],
  ['sage', 'Sage'],
  ['slate', 'Slate'],
  ['clay', 'Clay'],
] as const
export type Highlight = (typeof HIGHLIGHTS)[number][0]

export const isHighlight = (v: unknown): v is Highlight => HIGHLIGHTS.some(([k]) => k === v)
/** Always one of the known classes, whatever was stored: it ends up inside the post's HTML. */
export const hlClass = (v: unknown): `hl-${Highlight}` => `hl-${isHighlight(v) ? v : 'sand'}`
