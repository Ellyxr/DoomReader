import { useLayoutEffect, useRef } from 'react'

import { EASE, still } from '@/lib/motion'

type Places = Map<string, { top: number; el: HTMLElement }>

/**
 * Lets a list rearrange itself smoothly: items glide from their old place to the new one, new ones ease in, and ones
 * taken away fade where they were. Items are the elements with a `data-glide` name, anywhere inside the element the
 * returned ref is on, which must be positioned. `order` names the items in order: only a change to it moves anything.
 * Nothing moves when `quiet` changes too, such as the words being searched for.
 */
export function useGlide<T extends HTMLElement>(order: string, quiet: string) {
  const box = useRef<T>(null)
  const last = useRef<{ order: string; quiet: string; at: Places } | null>(null)
  // every render, so the places are fresh when the order next changes
  useLayoutEffect(() => {
    const root = box.current
    if (!root) return
    const at: Places = new Map()
    // offsets leave out transforms, so an item still gliding is measured where it is going
    for (const el of root.querySelectorAll<HTMLElement>('[data-glide]')) at.set(el.dataset.glide!, { top: el.offsetTop, el })
    const was = last.current
    last.current = { order, quiet, at }
    if (!was || was.order === order || was.quiet !== quiet || still()) return

    const from = -root.getBoundingClientRect().top
    const onScreen = (top: number, h: number) => top + h > from && top < from + innerHeight
    for (const [k, { top, el }] of at) {
      const old = was.at.get(k)
      if (!old) {
        if (onScreen(top, el.offsetHeight))
          el.animate([{ opacity: 0, transform: 'translateY(-10px) scale(0.98)' }, { opacity: 1, transform: 'none' }], {
            duration: 300,
            delay: 90,
            easing: EASE,
            fill: 'backwards',
          })
        continue
      }
      // one still on its way from the last change carries on from where it is
      const gliding = el.getAnimations().filter(a => a.id === 'glide')
      const off = gliding.length ? new DOMMatrixReadOnly(getComputedStyle(el).transform).m42 : 0
      gliding.forEach(a => a.cancel())
      const by = old.top + off - top
      if (Math.abs(by) < 1 || !(onScreen(top, el.offsetHeight) || onScreen(old.top, el.offsetHeight))) continue
      // from far away it comes in from just past the edge, rather than racing the length of the library
      const start = Math.max(-innerHeight, Math.min(innerHeight, by))
      el.animate([{ transform: `translateY(${start}px)` }, { transform: 'none' }], { id: 'glide', duration: 340, easing: EASE })
    }
    for (const [k, { top, el }] of was.at) {
      if (at.has(k) || !onScreen(top, 100)) continue
      const ghost = el.cloneNode(true) as HTMLElement
      ghost.removeAttribute('data-glide')
      ghost.inert = true
      ghost.ariaHidden = 'true'
      ghost.style.cssText = `position:absolute;left:0;right:0;top:${top}px;pointer-events:none`
      root.append(ghost)
      const gone = ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.96)' }], {
        duration: 200,
        easing: 'ease-in',
        fill: 'forwards',
      })
      const clear = () => ghost.remove()
      gone.finished.then(clear, clear)
    }
  })
  return box
}
