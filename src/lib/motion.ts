/** Whether the reader has asked their device for less movement. Everything that moves checks this first. */
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)' // quick start, soft landing

/** An icon pressed on springs past its size, with a ring spreading from it; pressed off, it only dips. */
export function pop(icon: Element | null, ring: Element | null, on: boolean) {
  if (!icon || still()) return
  if (!on)
    return void icon.animate([{ transform: 'scale(0.8)' }, { transform: 'none' }], { duration: 180, easing: 'ease-out' })
  icon.animate(
    [
      { transform: 'scale(0.6)' },
      { transform: 'scale(1.3)', offset: 0.45 },
      { transform: 'scale(0.94)', offset: 0.75 },
      { transform: 'none' },
    ],
    { duration: 380, easing: 'ease-out' },
  )
  ring?.animate(
    [
      { transform: 'scale(0.3)', opacity: 0.7 },
      { transform: 'scale(1.35)', opacity: 0 },
    ],
    { duration: 420, easing: EASE },
  )
}
