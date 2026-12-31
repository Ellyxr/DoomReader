import { useSyncExternalStore } from 'react'

/**
 * Reading days. A day counts once the day's goal of posts was read on it, in any book; the streak is how many counted days run
 * back from today, or from yesterday while today is still open. Kept in localStorage as { "2026-11-02": posts }.
 * The widget service worker (public/widgets-sw.js) works the week out the same way: keep the two in step.
 */

/** Until the reader sets one. */
const FIRST_GOAL = 5
export const MAX_GOAL = 999
const KEY = 'doomreader:days'
/** Days older than this are dropped; the longest streak shown is this long. */
const KEEP = 400

type Days = Record<string, number>
/** Goals by the day they were set, so that changing the goal leaves the days before it, and the streak, as they were. */
export type Goals = Record<string, number>
const GOALS_KEY = 'doomreader:goals'

const DAY = /^\d{4}-\d\d-\d\d$/
export function cleanGoals(v: unknown): Goals {
  if (!v || typeof v !== 'object') return {}
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k, n]) => DAY.test(k) && Number.isInteger(n) && n >= 1 && n <= MAX_GOAL)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .slice(-500),
  )
}

/** The goal on a day: the last one set by then. */
export function goalOn(goals: Goals, key: string) {
  let g = FIRST_GOAL
  for (const k of Object.keys(goals).sort()) if (k <= key) g = goals[k]
  return g
}

export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function load(): Days {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || '{}')
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {}
  } catch {
    return {}
  }
}

function loadGoals(): Goals {
  try {
    return cleanGoals(JSON.parse(localStorage.getItem(GOALS_KEY) || '{}'))
  } catch {
    return {}
  }
}

let days = load()
let goals = loadGoals()
const listeners = new Set<() => void>()

export interface DayView {
  key: string
  /** One letter, in the reader's language. */
  label: string
  posts: number
  met: boolean
  today: boolean
}

export interface Streak {
  count: number
  /** Posts read today. */
  today: number
  /** Posts to read today for it to count. */
  goal: number
  /** The last seven days, oldest first; the last is today. */
  week: DayView[]
}

const narrow = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' })

export function streakOf(d: Days, g: Goals, now = new Date()): Streak {
  const at = (back: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back)
  const posts = (back: number) => d[dayKey(at(back))] ?? 0
  const met = (back: number) => posts(back) >= goalOn(g, dayKey(at(back)))
  let count = 0
  for (let back = met(0) ? 0 : 1; back < KEEP && met(back); back++) count++
  const week = Array.from({ length: 7 }, (_, k) => {
    const back = 6 - k
    const date = at(back)
    return { key: dayKey(date), label: narrow.format(date), posts: posts(back), met: met(back), today: !back }
  })
  return { count, today: posts(0), goal: goalOn(g, dayKey(now)), week }
}

let snapshot = streakOf(days, goals)

/** The day and goal last celebrated on this device. */
const CHEERED_KEY = 'doomreader:cheered'
let cheered = ''
try {
  cheered = localStorage.getItem(CHEERED_KEY) ?? ''
} catch {
  /* private mode */
}

/**
 * Whether the goal just met is still to be celebrated here: once a day, and again if the goal was raised since. The
 * goal may already be passed by then, with posts synced from another device or a goal lowered below what was read.
 */
function toCheer({ today, goal }: Streak) {
  const day = dayKey(new Date())
  const [d, g] = cheered.split(' ')
  if (today < goal || (d === day && +g >= goal)) return false
  cheered = `${day} ${goal}`
  try {
    localStorage.setItem(CHEERED_KEY, cheered)
  } catch {
    /* private mode: remembered for this session */
  }
  return true
}

/** Counts one more post read today. Returns the streak when today's goal is met and not yet celebrated here. */
export function notePostRead(): Streak | null {
  const today = dayKey(new Date())
  const before = days[today] ?? 0
  days = { ...days, [today]: before + 1 }
  const cutoff = dayKey(new Date(Date.now() - KEEP * 864e5))
  for (const k of Object.keys(days)) if (k < cutoff) delete days[k]
  try {
    localStorage.setItem(KEY, JSON.stringify(days))
  } catch {
    /* private mode: the streak lasts for this session */
  }
  snapshot = streakOf(days, goals)
  listeners.forEach(l => l())
  return toCheer(snapshot) ? snapshot : null
}

export const readingDays = () => days
export const goalLog = () => goals

export function replaceGoals(next: Goals) {
  goals = cleanGoals(next)
  try {
    localStorage.setItem(GOALS_KEY, JSON.stringify(goals))
  } catch {
    /* private mode: it lasts for this session */
  }
  snapshot = streakOf(days, goals)
  listeners.forEach(l => l())
}
/** Sets the goal from today on. */
export const setGoal = (n: number) =>
  replaceGoals({ ...goals, [dayKey(new Date())]: Math.min(MAX_GOAL, Math.max(1, Math.round(n))) })

export interface StatDay {
  key: string
  date: Date
  posts: number
}

/** The last 30 days, oldest first, and the average posts a day over them or since the first day read, if later. */
export function statsOf(d: Days, now = new Date()): { days: StatDay[]; average: number; span: number } {
  const list = Array.from({ length: 30 }, (_, k) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29 + k)
    const key = dayKey(date)
    return { key, date, posts: d[key] ?? 0 }
  })
  const first = Object.keys(d).reduce((a, k) => (d[k] && k < a ? k : a), list[29].key)
  let counted = list.filter(x => x.key >= first)
  // today isn't over: a day not read on yet shouldn't pull the average down
  if (counted.length > 1 && !list[29].posts) counted = counted.slice(0, -1)
  return { days: list, average: counted.reduce((n, x) => n + x.posts, 0) / counted.length, span: counted.length }
}

/** Checks days from a backup, and puts them in order, oldest first. */
export function cleanDays(v: unknown): Days {
  if (!v || typeof v !== 'object') return {}
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k, n]) => /^\d{4}-\d\d-\d\d$/.test(k) && Number.isInteger(n) && n > 0 && n < 1e6)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .slice(-KEEP),
  )
}

/** Adds days read on other devices. Counts are never lowered, so a day once earned stays earned. */
export function mergeDays(other: Days) {
  const next = { ...days }
  for (const [k, n] of Object.entries(other)) next[k] = Math.max(next[k] ?? 0, n)
  if (Object.keys(next).every(k => next[k] === days[k])) return
  days = next
  try {
    localStorage.setItem(KEY, JSON.stringify(days))
  } catch {
    /* private mode: the streak lasts for this session */
  }
  snapshot = streakOf(days, goals)
  listeners.forEach(l => l())
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  // the day can turn over while the app is open
  const t = setInterval(() => {
    const next = streakOf(days, goals)
    if (next.week[6].key !== snapshot.week[6].key) {
      snapshot = next
      listeners.forEach(f => f())
    }
  }, 60_000)
  return () => {
    listeners.delete(l)
    clearInterval(t)
  }
}

export const useStreak = () => useSyncExternalStore(subscribe, () => snapshot)
export const useReadingDays = () => useSyncExternalStore(subscribe, readingDays)
export const onStreakChange = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
