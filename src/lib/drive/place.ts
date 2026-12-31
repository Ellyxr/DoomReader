import { cleanState, dataImage, int, num, obj, str } from '@/lib/clean'
import type { BookMeta, Note, ReadingState } from '@/lib/types'

/**
 * What changes about a book as it is read: its title here, the place, and likes, bookmarks and notes. Kept in Drive as
 * a small file beside the book's own, so reading on doesn't upload the book again.
 */
export interface Place {
  title: string
  originalTitle?: string
  pct: number
  /** 0 when never opened. */
  openedAt: number
  state: ReadingState
  /** A cover the reader chose (types customCover). */
  cover?: { cover: string; avatar: string }
}

const VERSION = 1

/** Always the same field order and sorting, so two places are equal exactly when their JSON is. */
function tidy(id: string, title: string, originalTitle: string, pct: number, openedAt: number, state: unknown, pic?: unknown): Place {
  const s = cleanState(id, state ?? {})!
  const [cover, avatar] = [dataImage(obj(pic).cover), dataImage(obj(pic).avatar)]
  const sorted = (v: number[]) => [...new Set(v)].sort((a, b) => a - b)
  return {
    title,
    ...(originalTitle ? { originalTitle } : {}),
    pct: Math.min(100, int(pct)),
    openedAt,
    state: { ...s, likes: sorted(s.likes), marks: sorted(s.marks) },
    ...(cover && avatar ? { cover: { cover, avatar } } : {}),
  }
}

export const placeOf = (m: BookMeta, state: ReadingState | undefined) =>
  tidy(m.id, m.title, m.originalTitle ?? '', m.progress, m.openedAt ?? 0, state, m.customCover && m)

export const samePlace = (a: Place, b: Place) => JSON.stringify(a) === JSON.stringify(b)

export const packPlace = (id: string, p: Place) =>
  new Blob([JSON.stringify({ app: 'doomreader', v: VERSION, id, ...p })], { type: 'application/json' })

/** Reads a place file back, treating it as untrusted. Null if it isn't one. */
export function unpackPlace(id: string, text: string): Place | null {
  let o: Record<string, unknown>
  try {
    o = obj(JSON.parse(text))
  } catch {
    return null
  }
  if (o.app !== 'doomreader' || o.id !== id) return null
  if (num(o.v) > VERSION) throw new Error('Your backup was made by a newer DoomReader. Reload to update the app.')
  return tidy(id, str(o.title, 500) || 'Untitled', str(o.originalTitle, 500), num(o.pct), num(o.openedAt), o.state, o.cover)
}

/**
 * Joins this device's place with Drive's. `base` is what both agreed on last time, which tells a note deleted here
 * from one added there; without it (a first sync) nothing is dropped. Where both changed the same thing, the
 * device that read last wins.
 */
export function mergePlace(here: Place, there: Place, base: Place | null): Place {
  if (base && samePlace(here, base)) return there
  if (base && samePlace(there, base)) return here
  const hereNewer = here.openedAt >= there.openedAt

  const pick = <T>(of: (p: Place) => T): T => {
    const [h, t, b] = [of(here), of(there), base && of(base)]
    const eq = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y)
    if (base && eq(h, b)) return t
    if (base && eq(t, b)) return h
    return hereNewer ? h : t
  }

  const keep = (h: number[], t: number[], b: number[] = []) =>
    [...new Set([...h, ...t])].filter(x => (h.includes(x) && t.includes(x)) || !b.includes(x)).sort((x, y) => x - y)

  const byId = (p: Place | null) => new Map((p?.state.notes ?? []).map(n => [n.id, n]))
  const [hn, tn, bn] = [byId(here), byId(there), byId(base)]
  const note = (id: string): Note[] => {
    const [h, t, b] = [hn.get(id), tn.get(id), bn.get(id)]
    const changed = (n: Note) => JSON.stringify(n) !== JSON.stringify(b)
    if (h && t) return [!changed(h) ? t : !changed(t) ? h : hereNewer ? h : t]
    const only = (h ?? t)!
    // missing on one side: deleted there, unless it is new or was edited since
    return b && !changed(only) ? [] : [only]
  }
  const order = pick(p => ({ ids: (p.state.notes ?? []).map(n => n.id), custom: !!p.state.notesCustom }))
  const ids = new Set([...order.ids, ...hn.keys(), ...tn.keys()])

  const name = pick(p => ({ title: p.title, original: p.originalTitle ?? '' }))
  // a book only just added here is at the start; that is not a place to go back to
  const at = !base && !here.state.seg ? there : pick(p => ({ pct: p.pct, state: { seg: p.state.seg } }))
  return tidy(here.state.id, name.title, name.original, at.pct, Math.max(here.openedAt, there.openedAt), {
    seg: at.state.seg,
    likes: keep(here.state.likes, there.state.likes, base?.state.likes),
    marks: keep(here.state.marks, there.state.marks, base?.state.marks),
    notes: [...ids].flatMap(note),
    notesCustom: order.custom,
  }, base ? pick(p => p.cover ?? null) : (here.cover ?? there.cover))
}
