import { useSyncExternalStore } from 'react'

import { dayKey } from '@/lib/streak'

/**
 * Books read to the end, as { book id: "2026-12-27" }. Kept apart from the books so the count outlives a deleted one,
 * and backed up with the settings. A book taken off the list keeps an empty entry, so other devices hear of it too.
 */
export type Finished = Record<string, string>

const KEY = 'doomreader:finished'
const MAX = 5000

/** Checks a log from storage or a backup, and puts it in order. */
export function cleanFinished(v: unknown): Finished {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  return Object.fromEntries(
    Object.entries(v)
      .filter(([id, day]) => /^[\w-]{1,200}$/.test(id) && typeof day === 'string' && /^(\d{4}-\d\d-\d\d)?$/.test(day))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .slice(0, MAX),
  )
}

function load(): Finished {
  try {
    return cleanFinished(JSON.parse(localStorage.getItem(KEY) || '{}'))
  } catch {
    return {}
  }
}

let log = load()
const listeners = new Set<() => void>()

export const finishedLog = () => log

export function replaceFinished(next: Finished) {
  log = cleanFinished(next)
  try {
    localStorage.setItem(KEY, JSON.stringify(log))
  } catch {
    /* private mode: it lasts for this session */
  }
  listeners.forEach(l => l())
}

/** Returns whether the book wasn't finished before. */
export function markFinished(id: string) {
  if (log[id]) return false
  replaceFinished({ ...log, [id]: dayKey(new Date()) })
  return true
}
export const markUnfinished = (id: string) => replaceFinished({ ...log, [id]: '' })
/** The reader took it off the list, rather than never having finished it. */
export const takenOff = (id: string) => log[id] === ''

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
export const useFinished = () => useSyncExternalStore(subscribe, finishedLog)
export const onFinishedChange = subscribe
