import { useLayoutEffect, useRef } from 'react'

/**
 * The line under a row of tabs, as wide as the label it is under (the elements marked `data-tab-label`). It slides to
 * the tab at index `at`, or along with a finger (`--swipe`, see SwipePanes). Goes inside the row, which must be positioned.
 */
export function TabLine({ at }: { at: number }) {
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const labels = [...(el?.parentElement?.querySelectorAll<HTMLElement>('[data-tab-label]') ?? [])]
    const here = labels[at]
    if (!el || !here) return
    const place = () => {
      const x = here.offsetLeft
      const w = here.offsetWidth
      const next = labels[at + 1] ?? here
      const prev = labels[at - 1] ?? here
      const set = (k: string, px: number) => el.style.setProperty(k, `${px}px`)
      set('--x', x)
      set('--w', w)
      set('--next-x', next.offsetLeft - x)
      set('--next-w', next.offsetWidth - w)
      set('--prev-x', prev.offsetLeft - x)
      set('--prev-w', prev.offsetWidth - w)
    }
    if (!el.style.getPropertyValue('--x')) {
      // drawn in place the first time, not slid in from the edge
      el.style.transition = 'none'
      place()
      void el.offsetWidth
      el.style.transition = ''
    } else place()
    // a label changes width with the font, a count or an arrow
    const watch = new ResizeObserver(place)
    labels.forEach(l => watch.observe(l))
    return () => watch.disconnect()
  }, [at])
  return <i ref={ref} aria-hidden className="tab-line-fit pointer-events-none absolute bottom-0 left-0 h-1 rounded-full bg-primary" />
}
