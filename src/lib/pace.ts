/**
 * How fast this reader reads, learned from how long posts stay under the header, and used for every "min left".
 * Imports nothing, so it can be tested on its own.
 */

/** About 240 words a minute at 5.5 characters a word: the pace until there is something to go by. */
export const DEFAULT_PACE = 1320
export const CHARS_PER_WORD = 5.5
const KEY = 'doomreader:pace'
/** The default counts as this many minutes of reading, so the estimate moves over gradually. */
const PRIOR_MIN = 5
/** Older reading counts for less once there is this much. */
const KEEP_MIN = 180
/** Characters a minute outside this (about 55 to 730 words) is skimming, or a phone left lying open. */
const SLOWEST = 300
const FASTEST = 4000
/** Posts passed within this time went by in one flick: the time before it was spent on all of them. */
const FLICK_MS = 1500
const LONGEST_MS = 10 * 60_000

interface Pace {
  chars: number
  mins: number
}

function load(): Pace {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || '{}')
    const ok = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0
    if (ok(o.chars) && ok(o.mins) && o.mins <= KEEP_MIN && o.chars <= o.mins * FASTEST) return { chars: o.chars, mins: o.mins }
  } catch {
    /* nothing learned yet, or not readable */
  }
  return { chars: 0, mins: 0 }
}

// read each time it is asked for a new screen: a backup can bring one in (lib/drive/settings)
export const charsPerMin = () => {
  const { chars, mins } = load()
  return (chars + DEFAULT_PACE * PRIOR_MIN) / (mins + PRIOR_MIN)
}
/** Words a minute, once enough has been read to say. */
export const wordsPerMin = () => (load().mins >= PRIOR_MIN ? Math.round(charsPerMin() / CHARS_PER_WORD / 5) * 5 : null)

function learn(chars: number, ms: number) {
  const mins = ms / 60_000
  if (chars < 100 || ms > LONGEST_MS || chars < mins * SLOWEST || chars > mins * FASTEST) return
  const p = load()
  p.chars += chars
  p.mins += mins
  if (p.mins > KEEP_MIN) {
    p.chars /= 2
    p.mins /= 2
  }
  try {
    localStorage.setItem(KEY, JSON.stringify({ chars: Math.round(p.chars), mins: Math.round(p.mins * 1000) / 1000 }))
  } catch {
    /* private mode: the default pace stays */
  }
}

/** One stretch of reading: `from` is where it began (in characters), `to` and `last` where and when it last moved. */
let run: { from: number; start: number; to: number; last: number } | null = null

/** Something else moved the feed, or the reader stopped to do something. */
export const pacePause = () => void (run = null)

/** The reader scrolled from one place in the book to another, both in characters from its start. */
export function paceStep(from: number, to: number, now: number) {
  if (to <= from) return pacePause()
  if (run && now - run.last < FLICK_MS) {
    run.to = to
    run.last = now
    return
  }
  if (run) learn(run.to - run.from, run.last - run.start)
  run = run ? { from: run.to, start: run.last, to, last: now } : { from: to, start: now, to, last: now }
}
