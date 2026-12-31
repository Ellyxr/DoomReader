import { useSyncExternalStore } from 'react'

import { ACCENTS, type Accent } from '@/lib/accents'
import type { PostLength } from '@/lib/feed'
import { still } from '@/lib/motion'
import { isHighlight, type Highlight } from '@/lib/highlightColors'
import { SORTS, type Sort } from '@/lib/shelves'

export type Theme = 'light' | 'sepia' | 'dark' | 'system'

export interface Prefs {
  len: PostLength
  /** Reading text size, FONT_SIZE.min–max. In px on a computer-sized scale: phones and tablets adjust it (textScale). */
  size: number
  /** 'custom' is a font the reader uploaded (lib/fonts). */
  font: 'sans' | 'serif' | 'custom'
  theme: Theme
  /** Room between lines of book text. */
  spacing: 'tight' | 'normal' | 'loose'
  /** The colour of buttons, links and progress bars. */
  accent: Accent
  /** Posts as on X, or with the book's name and picture only where a chapter starts. */
  style: 'x' | 'simple'
  align: 'left' | 'justify'
  /** Width of the page on tablets and computers. */
  width: 's' | 'm' | 'l'
  /** A faint paper grain behind the page. */
  paper: boolean
  /** The colour last used for a quote. */
  highlight: Highlight
  /** Holding a word shows what it means. */
  define: boolean
  /** The browser tab takes the title and cover of the book read last. */
  tabBook: boolean
  /** The reading streak shows as a number on the installed app's icon. */
  streakBadge: boolean
  /** The order of books in the library. */
  sort: Sort
  /** The start screen's tab: a preview of each book being read, or the whole library. */
  view: 'home' | 'library'
}

// Must match public/theme.js, which applies the theme before first paint.
const KEY = 'doomreader:prefs'
export const FONT_SIZE = { min: 13, max: 26, default: 17 }
const DEFAULTS: Prefs = { len: 'm', size: FONT_SIZE.default, font: 'sans', theme: 'system', spacing: 'normal', accent: 'own', style: 'x', align: 'left', width: 's', paper: false, highlight: 'sand', define: false, tabBook: true, streakBadge: false, sort: 'recent', view: 'home' }

/** Sizes were once Small / Medium / Large; those carry over as the px they stood for. */
const LEGACY_SIZE: Record<string, number> = { s: 15, m: 17, l: 20 }

export const clampSize = (n: unknown) => {
  const v = typeof n === 'string' ? LEGACY_SIZE[n] : n
  return typeof v === 'number' && Number.isFinite(v)
    ? Math.min(FONT_SIZE.max, Math.max(FONT_SIZE.min, Math.round(v)))
    : FONT_SIZE.default
}

function load(): Prefs {
  try {
    const p = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
    return { ...p, size: clampSize(p.size) }
  } catch {
    return DEFAULTS
  }
}

let prefs = load()
const listeners = new Set<() => void>()
const dark = matchMedia('(prefers-color-scheme: dark)')

const LINE_HEIGHT: Record<Prefs['spacing'], string> = { tight: '1.35', normal: '1.5', loose: '1.8' }
const PAGE_WIDTH: Record<Prefs['width'], string> = { s: '600px', m: '760px', l: '960px' }

/**
 * The same size looks big on a phone, held close to a narrow page, and small on a tablet, propped further away. So the
 * chosen size is scaled by the kind of screen. By the screen's short side, so turning it round changes nothing.
 */
function textScale() {
  if (Math.min(screen.width, screen.height) < 600) return 0.9
  return matchMedia('(pointer: coarse)').matches ? 1.2 : 1
}
/** The colour of the status bar on phones: each theme's background in src/index.css. */
const PAGE = { light: '#ffffff', sepia: '#f7eedd', dark: '#000000' }

/** The theme on screen, with 'system' worked out. */
export const resolvedTheme = () => (prefs.theme === 'system' ? (dark.matches ? 'dark' : 'light') : prefs.theme)

function apply() {
  const html = document.documentElement
  const theme = resolvedTheme()
  html.classList.toggle('dark', theme === 'dark')
  html.classList.toggle('theme-sepia', theme === 'sepia')
  html.classList.toggle('paper', prefs.paper)
  for (const [k] of ACCENTS) html.classList.toggle(`tint-${k}`, k !== 'own' && k === prefs.accent)
  html.style.colorScheme = theme === 'dark' ? 'dark' : 'light'
  html.style.setProperty('--lh', LINE_HEIGHT[prefs.spacing] ?? LINE_HEIGHT.normal)
  html.style.setProperty('--fs', `${Math.round(prefs.size * textScale() * 10) / 10}px`)
  html.style.setProperty('--page', PAGE_WIDTH[prefs.width] ?? PAGE_WIDTH.s)
  html.style.setProperty('--align', prefs.align === 'justify' ? 'justify' : 'start')
  html.style.setProperty('--hyphens', prefs.align === 'justify' ? 'auto' : 'manual')
  html.dataset.font = prefs.font
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', PAGE[theme])
}

dark.addEventListener('change', () => {
  apply()
  listeners.forEach(l => l())
})
// a folding phone opened, or the window moved to another screen
addEventListener('resize', apply)
apply()

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  if (prefs[key] === value) return
  save({ ...prefs, [key]: value })
  if (key !== 'view') changeListeners.forEach(l => l())
}

/** Settings that recolour the page. */
const COLOURS: (keyof Prefs)[] = ['theme', 'accent', 'paper']

/** Puts new colours on the page: the old ones fade into them, where the browser can. */
function recolour() {
  if (!document.startViewTransition || still() || document.hidden) return apply()
  const t = document.startViewTransition(apply)
  // cut short by the next one: that one shows the latest colours
  t.ready.catch(() => {})
}

function save(next: Prefs) {
  const fade = COLOURS.some(k => next[k] !== prefs[k])
  prefs = next
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
  } catch {
    /* private mode: prefs last for this session */
  }
  if (fade) recolour()
  else apply()
  listeners.forEach(l => l())
}

/* ---------- for the backup (lib/drive/settings) ---------- */

const changeListeners = new Set<() => void>()
/** When the reader changes a setting. Not for the start screen's tab, which isn't one. */
export const onPrefsChange = (l: () => void) => void changeListeners.add(l)

const oneOf =
  (...v: unknown[]) =>
  (x: unknown) =>
    v.includes(x)
const bool = (x: unknown) => typeof x === 'boolean'
/** What a setting from a backup may be. An uploaded font isn't in the backup, so 'custom' would have nothing to show. */
const VALID: Partial<Record<keyof Prefs, (v: unknown) => boolean>> = {
  len: oneOf('s', 'm', 'l'),
  size: v => typeof v === 'number' && clampSize(v) === v,
  font: oneOf('sans', 'serif'),
  theme: oneOf('light', 'sepia', 'dark', 'system'),
  spacing: oneOf('tight', 'normal', 'loose'),
  accent: oneOf(...ACCENTS.map(([k]) => k)),
  style: oneOf('x', 'simple'),
  align: oneOf('left', 'justify'),
  width: oneOf('s', 'm', 'l'),
  paper: bool,
  highlight: isHighlight,
  define: bool,
  tabBook: bool,
  streakBadge: bool,
  sort: oneOf(...SORTS.map(([k]) => k)),
}
const BACKED_UP = Object.keys(VALID) as (keyof Prefs)[]

export const usedPrefs = (): Partial<Prefs> => Object.fromEntries(BACKED_UP.map(k => [k, prefs[k]]))

/** This device's settings, with those still at their default taken from `other`. */
export const prefsWith = (other: Partial<Prefs>): Partial<Prefs> =>
  Object.fromEntries(BACKED_UP.map(k => [k, prefs[k] === DEFAULTS[k] && VALID[k]!(other[k]) ? other[k] : prefs[k]]))

export function replacePrefs(next: Partial<Prefs>) {
  if (BACKED_UP.some(k => k in next && next[k] !== prefs[k])) save({ ...prefs, ...next })
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export const usePrefs = () => useSyncExternalStore(subscribe, () => prefs)
/** For parts that only come in light and dark: sepia counts as light. */
export const useResolvedTheme = () =>
  useSyncExternalStore(subscribe, () => (resolvedTheme() === 'dark' ? 'dark' : 'light'))
