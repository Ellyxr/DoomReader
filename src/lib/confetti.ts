import { still } from '@/lib/motion'

/** Pieces from each side in each burst. */
const PIECES = 70
/** When each burst goes off, in ms. */
const BURSTS = [0, 260]
const LAST_MS = 3200
const COLOURS = ['#f94f6d', '#ffb629', '#2fc58c', '#3d9bff', '#9b6bff', '#ff7a3d']

interface Piece {
  born: number
  x: number
  y: number
  vx: number
  vy: number
  /** Turning on the page, and flipping over like paper. */
  turn: number
  spin: number
  flip: number
  flutter: number
  w: number
  h: number
  round: boolean
  colour: string
}

const between = (a: number, b: number) => a + Math.random() * (b - a)

let running = false

/** Confetti from both bottom corners, falling over the whole screen. It never takes a tap, and clears itself away. */
export function celebrate() {
  if (running || still() || document.hidden) return
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  running = true
  const W = innerWidth
  const H = innerHeight
  const dpr = Math.min(2, devicePixelRatio || 1)
  canvas.width = W * dpr
  canvas.height = H * dpr
  canvas.dataset.confetti = ''
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.cssText = `position:fixed;inset:0;width:${W}px;height:${H}px;pointer-events:none;z-index:2000000000`
  document.body.append(canvas)
  ctx.scale(dpr, dpr)

  // enough speed to get most of the way up, whatever the height of the screen
  const up = Math.sqrt(2 * 1100 * H) * 1.12
  const across = Math.min(W, 900)
  const pieces: Piece[] = BURSTS.flatMap(born =>
    [0, 1].flatMap(side =>
      Array.from({ length: PIECES }, (_, i) => {
        const size = between(6, 11)
        const long = i % 6 === 0 // a few streamers among the squares and dots
        return {
          born,
          x: side ? W + 8 : -8,
          y: H * between(0.86, 1),
          vx: (side ? -1 : 1) * between(0.1, 1.15) * across,
          vy: -between(0.45, 1) * up,
          turn: between(0, Math.PI * 2),
          spin: between(-7, 7),
          flip: between(0, Math.PI * 2),
          flutter: between(5, 13),
          w: long ? 4 : size,
          h: long ? size * 2.4 : size * between(0.6, 1),
          round: i % 5 === 1,
          colour: COLOURS[Math.floor(Math.random() * COLOURS.length)],
        }
      }),
    ),
  )

  const start = performance.now()
  let before = start
  const frame = (now: number) => {
    const t = now - start
    if (t >= LAST_MS) {
      canvas.remove()
      running = false
      return
    }
    // a stutter must not fling the pieces
    const dt = Math.min(0.034, Math.max(0, now - before) / 1000)
    before = now
    ctx.clearRect(0, 0, W, H)
    ctx.globalAlpha = Math.min(1, (LAST_MS - t) / 700)
    for (const p of pieces) {
      if (t < p.born) continue
      p.vx *= 1 - 1.5 * dt
      p.vy += 1100 * dt
      // paper falls slowly
      if (p.vy > 260) p.vy = 260
      p.x += (p.vx + Math.sin(p.flip) * 40) * dt
      p.y += p.vy * dt
      p.turn += p.spin * dt
      p.flip += p.flutter * dt
      if (p.y > H + 30) continue
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.turn)
      ctx.scale(1, Math.cos(p.flip))
      ctx.fillStyle = p.colour
      if (p.round) {
        ctx.beginPath()
        ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2)
        ctx.fill()
      } else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
      ctx.restore()
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}
