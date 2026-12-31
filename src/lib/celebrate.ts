import { still } from '@/lib/motion'

/** The ways to celebrate the day's goal (lib/parties). */
export const PARTIES = ['confetti', 'fireworks', 'shapes', 'frog', 'critters', 'jeepney', 'videoke', 'capybara'] as const
export type Party = (typeof PARTIES)[number]

const KEY = 'doomreader:parties'

/** The next one, drawn like cards from a shuffled pack, so none comes back until all have been seen. */
function draw(): Party {
  let pack: Party[] = []
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) || '[]')
    if (Array.isArray(kept)) pack = kept.filter((p): p is Party => PARTIES.includes(p))
  } catch {
    /* a new pack */
  }
  // the last card stays in, to keep it from also being the first of the next pack
  const last = pack.length === 1 ? pack[0] : null
  if (pack.length < 2) {
    pack = [...PARTIES]
    for (let i = pack.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[pack[i], pack[j]] = [pack[j], pack[i]]
    }
    if (pack[0] === last) pack.push(pack.shift()!)
  } else pack.shift()
  try {
    localStorage.setItem(KEY, JSON.stringify(pack))
  } catch {
    /* private mode: any of them, each time */
  }
  return pack[0]
}

let running = false

/** A few seconds of celebration over the whole screen, a different one each time. It never takes a tap. */
export async function celebrate() {
  if (running || still() || document.hidden) return
  running = true
  try {
    const { throwParty } = await import('@/lib/parties')
    await throwParty(draw())
  } catch (e) {
    console.error(e)
  } finally {
    running = false
  }
}
