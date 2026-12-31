import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ChevronUp, Pause, Play, Square } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Podcast } from '@/components/Podcast'
import type { Sleep } from '@/components/SleepTimer'
import { useMediaControls } from '@/hooks/useMediaControls'
import { RATES, useSpeech } from '@/hooks/useSpeech'
import { getMeta, movePlace, onLibraryChange } from '@/lib/db'
import { holdBook } from '@/lib/drive/lock'
import { previewOf, type Post, type PostLength } from '@/lib/feed'
import { markFinished } from '@/lib/finished'
import type { BookMeta, Chapter } from '@/lib/types'
import { readTo } from '@/lib/visit'
import { publishReading } from '@/lib/widgets'

/** What is being read aloud: a book, cut into posts of one length. */
export interface Listening {
  meta: BookMeta
  chapters: Chapter[]
  posts: Post[]
  total: number
  len: PostLength
}

/** The open book's page, which moves along with the voice and keeps the place itself. */
export interface Page {
  onPost: (i: number) => void
  /** Stopped from podcast mode, or the system's controls, at post `at`. */
  onStop: (at: number) => void
}

interface PlayerValue {
  /** The book being read aloud, playing or paused, and the post length it was cut to; null when there is none. */
  id: string | null
  len: PostLength | null
  post: number | null
  playing: boolean
  podcast: boolean
  start: (book: Listening, from: number) => void
  /** Shows podcast mode. */
  expand: () => void
  /** Stops without moving anything. */
  quit: () => void
  /** Connects the page of book `id` while it is open. Returns the way to disconnect it. */
  attach: (id: string, page: RefObject<Page>) => () => void
}

const PlayerContext = createContext<PlayerValue | null>(null)
export const usePlayer = () => useContext(PlayerContext)!

/**
 * Reading aloud, for the whole app: it goes on when the reader leaves the book, with the small player on whatever
 * screen they go to. While the book's own page is open that page follows along and saves the place; otherwise it is
 * saved here, and posts heard still count toward the day's goal.
 */
export function PlayerProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [book, setBook] = useState<Listening | null>(null)
  // set at once, since the voice starts within the tap
  const now = useRef<Listening | null>(null)
  const page = useRef<{ id: string; page: RefObject<Page> } | null>(null)
  const openPage = () => (page.current && page.current.id === now.current?.meta.id ? page.current.page.current : null)

  /** Keeps the place in a book whose page isn't open. */
  const keepPlace = (i: number, pct?: number) => {
    const b = now.current
    const p = b?.posts[i]
    if (!b || !p) return
    const chapter = (ch: number) => b.chapters[ch]?.title ?? ''
    void movePlace(b.meta.id, p.s, pct ?? p.pct, previewOf(p, chapter(p.ch))).catch(console.error)
    publishReading(b.meta, b.posts, i, chapter)
    readTo(b.meta.id, p.s)
  }

  const [podcast, setPodcast] = useState(false)
  const [sleep, setSleep] = useState<Sleep>(null)
  const speech = useSpeech({
    onPost: i => {
      const open = openPage()
      if (open) open.onPost(i)
      else keepPlace(i)
    },
    onFail: () => toast('Read aloud stopped', { description: 'This browser could not play its voice.' }),
    onEnd: () => {
      const b = now.current
      if (!b || openPage()) return
      keepPlace(b.posts.length - 1, 100)
      if (markFinished(b.meta.id)) toast('Book finished', { description: b.meta.title })
    },
    // a sleep timer lets the sentence finish, then pauses at the next one
    stopAt: (from, to) => {
      const posts = now.current?.posts ?? []
      const stop = sleep === 'chapter' ? posts[from]?.ch !== posts[to]?.ch : !!sleep && Date.now() >= sleep.until
      if (stop) setSleep(null)
      return stop
    },
  })
  const { post, playing, play, stop: quit } = speech
  const active = post !== null || playing
  // the timer, and the big screen, end with the listening
  if (sleep && !active) setSleep(null)
  if (podcast && !active) setPodcast(false)
  // going to another screen leaves the small player
  const [path, setPath] = useState(pathname)
  if (path !== pathname) {
    setPath(pathname)
    setPodcast(false)
  }

  const id = active && book ? book.meta.id : null
  // Drive leaves the place alone while this moves it (lib/drive/lock), and the voice stops if the book is deleted
  useEffect(() => {
    if (!id) return
    const { release } = holdBook(id)
    const off = onLibraryChange(() => {
      void getMeta(id).then(meta => {
        const b = now.current
        if (b?.meta.id !== id) return
        if (!meta) return quit()
        if (meta.title === b.meta.title && meta.cover === b.meta.cover && meta.avatar === b.meta.avatar) return
        setBook((now.current = { ...b, meta }))
      })
    })
    return () => {
      off()
      release()
    }
  }, [id, quit])

  const start = useCallback(
    (b: Listening, from: number) => {
      if (now.current?.meta.id !== b.meta.id) setSleep(null)
      now.current = b
      setBook(b)
      play(from, b.posts)
    },
    [play],
  )
  const expand = useCallback(() => {
    toast.dismiss() // toasts float above everything, controls included
    setPodcast(true)
  }, [])
  const attach = useCallback((id: string, p: RefObject<Page>) => {
    const mine = { id, page: p }
    page.current = mine
    return () => {
      if (page.current === mine) page.current = null
    }
  }, [])

  const toggle = () => {
    if (playing) return speech.pause()
    if (!now.current || post === null) return
    // one that ran out while paused must not stop this
    if (sleep && sleep !== 'chapter' && Date.now() >= sleep.until) setSleep(null)
    play(post, now.current.posts)
  }
  const stop = () => {
    const open = openPage()
    quit()
    if (post !== null) open?.onStop(post)
  }

  const at = book?.posts[post ?? 0]
  const chapter = book?.chapters[at?.ch ?? 0]?.title ?? ''
  useMediaControls({
    active: id !== null,
    playing,
    title: chapter || (book?.meta.title ?? ''),
    book: book?.meta.title ?? '',
    author: book?.meta.author ?? '',
    cover: book?.meta.cover ?? null,
    at: at?.before ?? 0,
    total: book?.total ?? 0,
    rate: speech.rate,
    onToggle: toggle,
    onSkip: speech.skip,
    onStop: stop,
  })

  const len = id ? (book?.len ?? null) : null
  const value = useMemo(
    () => ({ id, len, post, playing, podcast, start, expand, quit, attach }),
    [id, len, post, playing, podcast, start, expand, quit, attach],
  )
  const inBook = !!book && pathname === `/read/${book.meta.id}`

  return (
    <PlayerContext.Provider value={value}>
      {children}
      {id && book && !podcast && (
        <SmallPlayer
          playing={playing}
          rate={speech.rate}
          title={inBook ? (playing ? 'Reading aloud' : 'Paused') : book.meta.title}
          sub={chapter}
          // on Home and Library the + button has the other corner
          room={pathname.startsWith('/read/') ? 0 : 68}
          onToggle={toggle}
          onStop={quit}
          onRate={speech.setRate}
          onExpand={expand}
        />
      )}
      {book && (
        <Podcast
          // a book of its own: another one doesn't start from this one's last sentence
          key={book.meta.id}
          open={podcast}
          playing={playing}
          post={post}
          chunk={speech.chunk}
          posts={book.posts}
          rate={speech.rate}
          meta={book.meta}
          chapter={chapter}
          sleep={sleep}
          onSleep={setSleep}
          onToggle={toggle}
          onSkip={speech.skip}
          onRate={speech.setRate}
          onMinimize={() => setPodcast(false)}
          onOpenBook={() => (inBook ? setPodcast(false) : void navigate(`/read/${book.meta.id}`))}
          inBook={inBook}
          onStop={stop}
        />
      )}
    </PlayerContext.Provider>
  )
}

/** Shown while something is being read aloud, on every screen, in the bottom left corner. Opens podcast mode. */
function SmallPlayer({
  playing,
  rate,
  title,
  sub,
  room,
  onToggle,
  onStop,
  onRate,
  onExpand,
}: {
  playing: boolean
  rate: number
  title: string
  sub: string
  /** Width to leave free on the right, in px. */
  room: number
  onToggle: () => void
  onStop: () => void
  onRate: (r: number) => void
  onExpand: () => void
}) {
  const next = RATES[(RATES.indexOf(rate as (typeof RATES)[number]) + 1) % RATES.length]
  // the shortcuts on Home, and auto-scroll, move up out of its way (--player in index.css)
  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--player', '68px')
    return () => void root.style.removeProperty('--player')
  }, [])
  return (
    <div
      role="region"
      aria-label="Read aloud"
      data-player
      className="fixed z-25 flex h-14 items-center gap-1 rounded-full border bg-background pr-2 pl-1.5 shadow-pop duration-300 animate-in fade-in-0 slide-in-from-bottom-4 motion-reduce:animate-none"
      style={{
        bottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
        left: 'calc(max(16px, (100vw - var(--page)) / 2 + 16px) + env(safe-area-inset-left, 0px))',
        maxWidth: `calc(min(100vw, var(--page)) - ${32 + room}px)`,
      }}
    >
      <button
        onClick={onToggle}
        aria-label={playing ? 'Pause' : 'Resume'}
        className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-white hover:bg-primary/90"
      >
        {playing ? <Pause className="size-5 fill-current" /> : <Play className="size-5 fill-current" />}
      </button>
      <button
        onClick={onExpand}
        aria-label="Open podcast mode"
        className="flex min-w-0 flex-1 items-center gap-1 self-stretch rounded-full px-2 text-left text-[13px] hover:bg-accent"
      >
        <span className="min-w-0 flex-1">
          <b className="block truncate font-bold">{title}</b>
          <span className="block truncate text-muted-foreground">{sub}</span>
        </span>
        <ChevronUp className="size-5 shrink-0 text-muted-foreground" />
      </button>
      <button
        onClick={() => onRate(next)}
        aria-label={`Speed ${rate}×, change to ${next}×`}
        className="h-9 shrink-0 rounded-full px-2 text-[13px] font-bold tabular-nums hover:bg-accent"
      >
        {rate}×
      </button>
      <button
        onClick={onStop}
        aria-label="Stop reading aloud"
        className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-accent"
      >
        <Square className="size-4 fill-current" />
      </button>
    </div>
  )
}
