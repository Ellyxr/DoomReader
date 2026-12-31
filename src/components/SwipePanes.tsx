import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

import { EASE, still } from '@/lib/motion'
import { cn } from '@/lib/utils'

/** A finger moves this far before it is clear which way it is going. */
const SLOP_PX = 10
/** Touches starting this close to the edge of the screen are the phone's own "back" gesture. */
const EDGE_PX = 24
/** Let go past this share of the width, or this fast (px/ms), and it goes to the other pane; otherwise it springs back. */
const FAR = 0.35
const FAST = 0.4
const SETTLE_MS = 260
/** A finger that rested this long first is holding something: a word to select, or a card. Less than either's hold. */
const REST_MS = 300

/** Whether a touch here belongs to something that scrolls sideways itself, such as a row of pictures. */
function inScroller(target: EventTarget | null, within: Element) {
  for (let n = target as Element | null; n && n !== within; n = n.parentElement)
    if (n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true
  return false
}

/**
 * Panes side by side, one on screen, swiped between with a finger. The neighbour is only drawn once a swipe starts,
 * scrolled to where it will be once it lands: its top, or `scrollOf`. Scrolling there is left to `onChange`. `--swipe` on
 * the page is how far along the swipe is (-1 to 1), for the tabs to follow.
 */
export function SwipePanes<K extends string>({
  panes,
  value,
  onChange,
  enabled,
  keep,
  scrollOf,
  render,
}: {
  panes: readonly K[]
  /** Null while something else is shown in their place. */
  value: K | null
  onChange: (k: K) => void
  enabled: boolean
  /** A pane that stays in the page, hidden, while another is on screen. */
  keep?: K
  scrollOf?: (k: K) => number
  render: (k: K) => ReactNode
}) {
  const track = useRef<HTMLDivElement>(null)
  /** The neighbour being swiped in: which side it is on, and how far down, to line up with the header. */
  const [peek, setPeek] = useState<{ k: K; side: 1 | -1; top: number } | null>(null)
  const live = useRef({ value, onChange, panes, scrollOf })
  useLayoutEffect(() => {
    live.current = { value, onChange, panes, scrollOf }
  })

  useEffect(() => {
    const el = track.current
    if (!el || !enabled) return
    const root = document.documentElement
    let from: { id: number; x: number; y: number; down: PointerEvent } | null = null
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
      }
      place(go ? -d.side * d.w : 0, d.w, true)
      finish = end
      const timer = setTimeout(end, still() ? 0 : SETTLE_MS)
    }

    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || !e.isPrimary) return
      finish?.() // a new swipe can follow at once
      const skip = e.clientX < EDGE_PX || e.clientX > innerWidth - EDGE_PX || inScroller(e.target, el)
      from = skip ? null : { id: e.pointerId, x: e.clientX, y: e.clientY, down: e }
    }
    const move = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return
      const dx = e.clientX - from.x
      if (!drag) {
        const dy = e.clientY - from.y
        if (Math.hypot(dx, dy) <= SLOP_PX) return // the same point at which a held Home card lets go
        const side = dx < 0 ? 1 : -1
        const { panes, value, scrollOf } = live.current
        const to = value === null ? undefined : panes[panes.indexOf(value) + side]
        // up or down, nowhere to go, a hold, or something that is dragged itself (a note's handle)
        if (Math.abs(dx) < Math.abs(dy) * 1.3 || !to || e.timeStamp - from.down.timeStamp > REST_MS || from.down.defaultPrevented)
          return void (from = null)
        const box = el.getBoundingClientRect()
        const header = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0
        flushSync(() => setPeek({ k: to, side, top: Math.max(0, header - box.top) - (scrollOf?.(to) ?? 0) }))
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
          const off = k !== value && !side
          if (off && k !== keep) return null
          return (
            <div
              key={k}
              hidden={off}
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
