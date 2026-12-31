import { useCallback, useLayoutEffect, useRef } from 'react'

import { EASE, still } from '@/lib/motion'

/** Let go after this many px, or this fast (px/ms), and the sheet closes; otherwise it springs back. */
const FAR = 110
const FAST = 0.5
/** A finger moves this far before it counts as a drag. */
const SLOP = 6

/**
 * Closing a sheet by dragging it down with a finger, from anywhere on it. Returns a ref for the sheet. What scrolls
 * inside still scrolls: the sheet only follows a finger that pulls down when that content is at its top. The sheet
 * keeps its place when it closes, so its own way out (a slide down) carries on from under the finger.
 */
export function useDragDown(onClose: () => void) {
  const live = useRef(onClose)
  useLayoutEffect(() => {
    live.current = onClose
  })
  return useCallback((el: HTMLElement | null) => {
    if (!el) return
    let from: { x: number; y: number } | null = null
    let drag: { dy: number; y: number; t: number; v: number } | null = null

    const start = (e: TouchEvent) => {
      if (e.touches.length > 1) return end(e)
      from = null
      const t = e.target as Element
      if (t.closest('input, textarea, select')) return
      for (let n: Element | null = t; n && el.contains(n); n = n.parentElement) if (n.scrollTop > 0) return
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    }
    const move = (e: TouchEvent) => {
      if (!from) return
      const { clientX, clientY } = e.touches[0]
      const dy = clientY - from.y
      if (!drag) {
        const dx = clientX - from.x
        if (Math.hypot(dx, dy) < SLOP) return
        // the browser has it already, or it goes up or sideways
        if (!e.cancelable || dy < Math.abs(dx) * 1.2) return void (from = null)
        from.y = clientY
        drag = { dy: 0, y: clientY, t: e.timeStamp, v: 0 }
        el.style.transition = 'none'
      }
      e.preventDefault()
      drag.dy = Math.max(0, clientY - from.y)
      const dt = e.timeStamp - drag.t
      if (dt > 0) drag.v = 0.6 * ((clientY - drag.y) / dt) + 0.4 * drag.v
      drag.y = clientY
      drag.t = e.timeStamp
      el.style.transform = `translateY(${drag.dy}px)`
    }
    function end(e: TouchEvent) {
      from = null
      const d = drag
      drag = null
      if (!d) return
      const v = e.timeStamp - d.t > 80 ? 0 : d.v
      if (e.type === 'touchend' && (v > FAST || (v > -FAST && d.dy > FAR))) return live.current()
      el!.style.transition = still() ? '' : `transform 260ms ${EASE}`
      el!.style.transform = ''
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
    }
  }, [])
}
