import { useEffect, useRef } from 'react'

/** A few seconds of silence. Phones only show media controls for a page that is playing sound, and the browser's own voice doesn't count as that. */
let silence: HTMLAudioElement | null = null
function silentAudio() {
  if (silence) return silence
  const rate = 8000
  const n = rate * 10 // anything under 5 seconds isn't given controls
  const b = new DataView(new ArrayBuffer(44 + n))
  const put = (at: number, s: string) => [...s].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)))
  put(0, 'RIFF')
  b.setUint32(4, 36 + n, true)
  put(8, 'WAVEfmt ')
  b.setUint32(16, 16, true)
  b.setUint16(20, 1, true)
  b.setUint16(22, 1, true)
  b.setUint32(24, rate, true)
  b.setUint32(28, rate, true)
  b.setUint16(32, 1, true)
  b.setUint16(34, 8, true)
  put(36, 'data')
  b.setUint32(40, n, true)
  new Uint8Array(b.buffer, 44).fill(128)
  silence = new Audio(URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' })))
  silence.loop = true
  return silence
}

/** Characters the voice reads in a second at 1×, for the time shown on the controls. */
const CHARS_PER_SEC = 14

/** Play, pause and skip on the lock screen, in notifications and on headphones, while reading aloud. */
export function useMediaControls(p: {
  /** Listening, playing or paused. */
  active: boolean
  playing: boolean
  title: string
  book: string
  author: string
  cover: string | null
  /** Where the voice is and how long the book is, in characters. */
  at: number
  total: number
  rate: number
  onToggle: () => void
  onSkip: (by: number) => void
  onStop: () => void
}) {
  const { active, playing, title, book, author, cover, at, total, rate } = p
  const live = useRef(p)
  useEffect(() => {
    live.current = p
  })

  useEffect(() => {
    const ms = navigator.mediaSession
    if (!active || !ms) return
    const on: [MediaSessionAction, () => void][] = [
      ['play', () => !live.current.playing && live.current.onToggle()],
      ['pause', () => live.current.playing && live.current.onToggle()],
      ['previoustrack', () => live.current.onSkip(-1)],
      ['nexttrack', () => live.current.onSkip(1)],
      ['stop', () => live.current.onStop()],
    ]
    const set = (a: MediaSessionAction, f: (() => void) | null) => {
      try {
        ms.setActionHandler(a, f)
      } catch {
        /* this browser doesn't have that button */
      }
    }
    on.forEach(([a, f]) => set(a, f))
    return () => {
      on.forEach(([a]) => set(a, null))
      silence?.pause()
      ms.metadata = null
      ms.playbackState = 'none'
    }
  }, [active])

  useEffect(() => {
    const ms = navigator.mediaSession
    if (!active || !ms) return
    // the voice reads on without the controls if the silence can't play
    if (playing) void silentAudio().play().catch(() => {})
    else silence?.pause()
    ms.playbackState = playing ? 'playing' : 'paused'
  }, [active, playing])

  useEffect(() => {
    if (!active || !navigator.mediaSession) return
    navigator.mediaSession.metadata = new MediaMetadata({
      title,
      // the second line is all that most controls show below the title
      artist: book,
      album: author,
      artwork: [cover ? { src: cover, type: 'image/jpeg' } : { src: new URL('pwa-512x512.png', document.baseURI).href, sizes: '512x512', type: 'image/png' }],
    })
  }, [active, title, book, author, cover])

  useEffect(() => {
    if (!active || !total) return
    const duration = total / CHARS_PER_SEC / rate
    try {
      navigator.mediaSession?.setPositionState?.({ duration, position: Math.min(duration, at / CHARS_PER_SEC / rate) })
    } catch {
      /* the controls just don't show a time */
    }
  }, [active, playing, at, total, rate])
}
