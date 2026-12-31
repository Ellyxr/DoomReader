/** Muted colours for buttons, links and progress bars. They are in src/index.css (`.tint-…`); public/theme.js lists them too. */
export const ACCENTS = [
  ['own', 'Default'],
  ['slate', 'Slate'],
  ['sage', 'Sage'],
  ['clay', 'Clay'],
  ['plum', 'Plum'],
  ['ochre', 'Ochre'],
  ['stone', 'Stone'],
] as const
export type Accent = (typeof ACCENTS)[number][0]
