import { prefsWith, replacePrefs, usedPrefs, type Prefs } from '@/hooks/prefs'
import { obj, str } from '@/lib/clean'
import { cleanFinished, finishedLog, replaceFinished, type Finished } from '@/lib/finished'
import { cleanShortcuts, currentShortcuts, MAX_SHORTCUTS, replaceShortcuts, type Shortcut } from '@/lib/shortcuts'
import { cleanDays, cleanGoals, goalLog, mergeDays, readingDays, replaceGoals, type Goals } from '@/lib/streak'

/**
 * The reader's settings, streak and shortcuts, kept in Drive as one small file so they come back with the books.
 *
 * The streak, shortcuts, daily goal and finished books are the reader's, so they stay the same on every device. Settings are the device's: a text
 * size chosen for a phone shouldn't follow to a laptop. A device only takes them from Drive when it first connects,
 * and only for what is still at its default here.
 */
export interface Settings {
  prefs: Partial<Prefs>
  days: Record<string, number>
  shortcuts: Shortcut[]
  /** Missing from files saved before it was kept. */
  finished?: Finished
  goals?: Goals
  /** Small choices kept under their own keys; whatever reads them checks them. */
  extras: Record<string, string>
}

const VERSION = 1
const EXTRAS = ['doomreader:card', 'doomreader:tts-rate', 'doomreader:podcast-mode', 'doomreader:pace']

const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
export const sameSettings = (a: Settings, b: Settings) => eq(a, b)

/** Always in the same order, so equal extras have equal JSON. */
const pickExtras = (get: (k: string) => unknown) => {
  const out: Record<string, string> = {}
  for (const k of EXTRAS) {
    const v = get(k)
    if (typeof v === 'string') out[k] = str(v, 500)
  }
  return out
}

export const localSettings = (): Settings => ({
  prefs: usedPrefs(),
  days: cleanDays(readingDays()),
  shortcuts: currentShortcuts(),
  finished: finishedLog(),
  goals: goalLog(),
  extras: pickExtras(k => localStorage.getItem(k)),
})

export function applySettings(s: Settings) {
  replacePrefs(s.prefs)
  mergeDays(s.days)
  if (!eq(s.shortcuts, currentShortcuts())) replaceShortcuts(s.shortcuts)
  if (s.finished && !eq(s.finished, finishedLog())) replaceFinished(s.finished)
  if (s.goals && !eq(s.goals, goalLog())) replaceGoals(s.goals)
  for (const [k, v] of Object.entries(s.extras)) if (localStorage.getItem(k) !== v) localStorage.setItem(k, v)
}

export const packSettings = (s: Settings) =>
  new Blob([JSON.stringify({ app: 'doomreader', v: VERSION, ...s })], { type: 'application/json' })

/** Reads a settings file back, treating it as untrusted. Null if it isn't one. */
export function unpackSettings(text: string): Settings | null {
  let o: Record<string, unknown>
  try {
    o = obj(JSON.parse(text))
  } catch {
    return null
  }
  if (o.app !== 'doomreader') return null
  if (Number(o.v) > VERSION) throw new Error('Your backup was made by a newer DoomReader. Reload to update the app.')
  const raw = obj(o.extras)
  return {
    // each one is checked before it is used (prefsWith)
    prefs: obj(o.prefs) as Partial<Prefs>,
    days: cleanDays(o.days),
    shortcuts: cleanShortcuts(o.shortcuts),
    ...(o.finished === undefined ? {} : { finished: cleanFinished(o.finished) }),
    ...(o.goals === undefined ? {} : { goals: cleanGoals(o.goals) }),
    extras: pickExtras(k => raw[k]),
  }
}

/** Entry by entry: the side that changed since `base` wins; if both did, the later day or higher goal. */
function mergeLog<T extends string | number>(
  here: Record<string, T> = {},
  there: Record<string, T> | undefined,
  base: Record<string, T> | undefined,
): Record<string, T> {
  if (!there) return here
  const out: Record<string, T> = {}
  for (const id of new Set([...Object.keys(here), ...Object.keys(there)])) {
    const [h, t, b] = [here[id], there[id], base?.[id]]
    out[id] = (h === undefined ? t : t === undefined ? h : base && h === b ? t : base && t === b ? h : h > t ? h : t) as T
  }
  return out
}

/** `mine` is what this device should have, `file` what Drive should. `base` is what this device last agreed to. */
export function mergeSettings(here: Settings, there: Settings, base: Settings | null): { mine: Settings; file: Settings } {
  const most: Record<string, number> = { ...here.days }
  for (const [k, n] of Object.entries(there.days)) most[k] = Math.max(most[k] ?? 0, n)
  const days = cleanDays(most)

  const shortcuts =
    base && eq(here.shortcuts, base.shortcuts)
      ? there.shortcuts
      : base && eq(there.shortcuts, base.shortcuts)
        ? here.shortcuts
        : [...here.shortcuts, ...there.shortcuts.filter(t => !here.shortcuts.some(h => h.url === t.url))].slice(0, MAX_SHORTCUTS)

  const finished = cleanFinished(mergeLog(here.finished, there.finished, base?.finished))
  const goals = cleanGoals(mergeLog(here.goals, there.goals, base?.goals))
  const prefs = base ? here.prefs : prefsWith(there.prefs)
  const extras = base ? here.extras : pickExtras(k => here.extras[k] ?? there.extras[k])
  return {
    mine: { prefs, days, shortcuts, finished, goals, extras },
    file: {
      // nothing changed here: leave what another device saved
      prefs: base && eq(here.prefs, base.prefs) ? there.prefs : prefs,
      days,
      shortcuts,
      finished,
      goals,
      extras: base && eq(here.extras, base.extras) ? there.extras : extras,
    },
  }
}
