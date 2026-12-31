import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

import { cn } from '@/lib/utils'

/** A finger moves this far before it is clear which way it is going. */
const SLOP_PX = 10
/** Touches starting this close to the edge of the screen are the phone's own "back" gesture. */
const EDGE_PX = 24
/** Let go past this share of the width, or this fast (px/ms), and it goes to the other pane; otherwise it springs back. */
const FAR = 0.35
const FAST = 0.4
const SETTLE_MS = 260
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Panes side by side, one on screen, swiped between with a finger. The neighbour is only drawn once a swipe starts. It
 * shows from its top, which is where it lands. `--swipe` on the page is how far along the swipe is (-1 to 1), for the
 * tabs to follow.
 */
export function SwipePanes<K extends string>({
  panes,
  value,
  onChange,
  enabled,
  render,
}: {
  panes: readonly K[]
  value: K
  onChange: (k: K) => void
  enabled: boolean
  render: (k: K) => ReactNode
}) {
  const track = useRef<HTMLDivElement>(null)
  /** The neighbour being swiped in: which side it is on, and how far down, to line up with the header. */
  const [peek, setPeek] = useState<{ k: K; side: 1 | -1; top: number } | null>(null)
  const live = useRef({ value, onChange, panes })
  useLayoutEffect(() => {
    live.current = { value, onChange, panes }
  })

  useEffect(() => {
    const el = track.current
    if (!el || !enabled) return
    const root = document.documentElement
    let from: { id: number; x: number; y: number } | null = null
    let drag: { to: K; side: 1 | -1; w: number; dx: number; x: number; t: number; v: number } | null = null
    let finish: (() => void) | null = null

    const place = (dx: number, w: number, settle: boolean) => {
      el.style.transition = settle ? `transform ${SETTLE_MS}ms ${EASE}` : 'none'
      el.style.transform = `translate3d(${dx}px, 0, 0)`
      root.style.setProperty('--swipe', String(-dx / w))
      root.toggleAttribute('data-swiping', !settle)
    }
    const clear = () => {
      el.style.transition = el.style.transform = ''
      root.style.removeProperty('--swipe')
      root.removeAttribute('data-swiping')
    }
    /** Slides the rest of the way, then makes it real. */
    const settle = (go: boolean) => {
      const d = drag!
      drag = null
      const end = () => {
        clearTimeout(timer)
        finish = null
        flushSync(() => {
          setPeek(null)
          if (go) live.current.onChange(d.to)
        })
        clear()
        if (go) scrollTo(0, 0)
      }
      place(go ? -d.side * d.w : 0, d.w, true)
      finish = end
      const timer = setTimeout(end, still() ? 0 : SETTLE_MS)
    }

    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || !e.isPrimary) return
      finish?.() // a new swipe can follow at once
      from = e.clientX < EDGE_PX || e.clientX > innerWidth - EDGE_PX ? null : { id: e.pointerId, x: e.clientX, y: e.clientY }
    }
    const move = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return
      const dx = e.clientX - from.x
      if (!drag) {
        const dy = e.clientY - from.y
        if (Math.hypot(dx, dy) <= SLOP_PX) return // the same point at which a held Home card lets go
        const side = dx < 0 ? 1 : -1
        const { panes, value } = live.current
        const to = panes[panes.indexOf(value) + side]
        if (Math.abs(dx) < Math.abs(dy) * 1.3 || !to) return void (from = null)
        const box = el.getBoundingClientRect()
        const header = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0
        flushSync(() => setPeek({ k: to, side, top: Math.max(0, header - box.top) }))
        drag = { to, side, w: box.width, dx: 0, x: e.clientX, t: e.timeStamp, v: 0 }
        from.x = e.clientX // starts from here, so the page doesn't jump by the distance it took to tell
        el.setPointerCapture(e.pointerId)
        return place(0, drag.w, false)
      }
      // not past the neighbour, nor back beyond the start
      drag.dx = drag.side === 1 ? Math.max(-drag.w, Math.min(0, dx)) : Math.min(drag.w, Math.max(0, dx))
      const dt = e.timeStamp - drag.t
      if (dt > 0) drag.v = 0.6 * ((e.clientX - drag.x) / dt) + 0.4 * drag.v
      drag.x = e.clientX
      drag.t = e.timeStamp
      place(drag.dx, drag.w, false)
    }
    const up = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return
      from = null
      if (!drag) return
      // held still before letting go: the speed is long gone
      const v = e.timeStamp - drag.t > 80 ? 0 : -drag.v * drag.side
      settle(v > FAST || (v > -FAST && Math.abs(drag.dx) > drag.w * FAR))
    }
    const cancel = (e: PointerEvent) => {
      if (from && e.pointerId !== from.id) return
      from = null
      if (drag) settle(false)
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', cancel)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', cancel)
      clear()
    }
  }, [enabled])

  return (
    <div className="overflow-x-clip">
      {/* up and down stays the browser's; sideways comes here. Tall enough to swipe below a short list */}
      <div ref={track} className={cn('relative', enabled && 'min-h-[75dvh] touch-pan-y touch-pinch-zoom')}>
        {panes.map(k => {
          const side = peek?.k === k
          if (k !== value && !side) return null
          return (
            <div
              key={k}
              inert={side}
              className={side ? 'absolute w-full' : undefined}
              style={side ? { top: peek.top, left: `${peek.side * 100}%` } : undefined}
            >
              {render(k)}
            </div>
          )
        })}
      </div>
    </div>
  )
}
