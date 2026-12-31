import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowDownUp,
  ArrowUp,
  ChevronUp,
  Copy,
  GripVertical,
  Headphones,
  Highlighter,
  MessageSquarePlus,
  Pause,
  Pencil,
  Play,
  Search,
  Share,
  Square,
  X,
} from 'lucide-react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'

import { BookAvatar } from '@/components/BookAvatar'
import { PinIcon } from '@/components/icons'
import { HighlightPicker } from '@/components/HighlightPicker'
import { useMediaControls } from '@/hooks/useMediaControls'
import { useImporter } from '@/components/Importer'
import { NoteComposer, type Draft } from '@/components/NoteComposer'
import { Podcast } from '@/components/Podcast'
import { QuoteCardSheet, type CardRequest } from '@/components/QuoteCardSheet'
import {
  ago,
  handleOf,
  PostCard,
  PostShell,
  QuoteMark,
  YouAvatar,
  type Author,
  type PostAction,
} from '@/components/PostCard'
import { SettingsPopover } from '@/components/SettingsPopover'
import type { Sleep } from '@/components/SleepTimer'
import { SwipePanes } from '@/components/SwipePanes'
import { SyncDialog } from '@/components/SyncDialog'
import { TabLine } from '@/components/TabLine'
import { Button } from '@/components/ui/button'
import { WordTip } from '@/components/WordTip'
import { setPref, usePrefs } from '@/hooks/prefs'
import { useAutoScroll, type AutoScroll } from '@/hooks/useAutoScroll'
import { useReorder } from '@/hooks/useReorder'
import { useSentenceSelect } from '@/hooks/useSentenceSelect'
import { RATES, speechSupported, useSpeech } from '@/hooks/useSpeech'
import { celebrate } from '@/lib/confetti'
import { getBook, getState, markOpened, saveState } from '@/lib/db'
import { downloadDictionary } from '@/lib/dictionary'
import { holdBook } from '@/lib/drive/lock'
import {
  buildPosts,
  buildSegments,
  fmtMins,
  minsOf,
  isOn,
  plainText,
  postIndexOfSeg,
  previewOf,
  searchBook,
  toggled,
  type Post,
  type Segment,
} from '@/lib/feed'
import { segOfQuote } from '@/lib/highlight'
import { markFinished, takenOff } from '@/lib/finished'
import { pacePause, paceStep } from '@/lib/pace'
import type { Highlight } from '@/lib/highlightColors'
import { bookShown } from '@/lib/morph'
import { inBookOrder, insertByBook, moved, sortByBook } from '@/lib/notes'
import { notePostRead } from '@/lib/streak'
import { takePendingSync, type SyncPayload } from '@/lib/sync'
import type { BookMeta, Chapter, Note } from '@/lib/types'
import { cn } from '@/lib/utils'
import { publishReading } from '@/lib/widgets'

type Tab = 'feed' | 'chapters' | 'saved' | 'notes' | 'search'
const TABS: [Tab, string][] = [
  ['feed', 'Reading'],
  ['chapters', 'Chapters'],
  ['saved', 'Saved'],
  ['notes', 'Notes'],
]
const PANES = TABS.map(([t]) => t)
type Saved = { seg: number; likes: number[]; marks: number[]; notes?: Note[]; notesCustom?: boolean }

const vibrateOnce = () => {
  try {
    navigator.vibrate?.(15)
  } catch {
    /* not on this device */
  }
}

const newId = () => globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2)
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

async function copyText(txt: string) {
  try {
    await navigator.clipboard.writeText(txt)
    return true
  } catch {
    return false
  }
}

export default function Reader() {
  const { id = '' } = useParams()
  const [loaded, setLoaded] = useState<{
    id: string
    book: { meta: BookMeta; chapters: Chapter[] } | null
    saved: Saved
  } | null>(null)

  useEffect(() => {
    let live = true
    // a sync link opened before this book was added takes effect now
    // held while the book is open, so a place arriving from Drive isn't saved under this page and then overwritten
    const { held, release } = holdBook(id)
    const synced = held.then(() => takePendingSync(id)).catch(() => null)
    void Promise.all([held.then(() => getBook(id)), synced.then(() => getState(id)), synced]).then(([b, s, p]) => {
      if (!live) return
      setLoaded({ id, book: b, saved: s ?? { seg: 0, likes: [], marks: [] } })
      if (b) void markOpened(id)
      else release()
      if (b && p) toast(`Picked up at ${p.pct}%`, { description: 'From your other device.' })
    })
    return () => {
      live = false
      release()
    }
  }, [id])

  if (loaded?.id !== id) return <div className="mx-auto min-h-screen max-w-(--page) min-[601px]:border-x" />
  if (!loaded.book) return <NotFound />
  return <Feed key={id} meta={loaded.book.meta} chapters={loaded.book.chapters} saved={loaded.saved} />
}

function NotFound() {
  return (
    <div className="mx-auto min-h-screen max-w-(--page) min-[601px]:border-x">
      <div className="mx-auto max-w-[420px] px-8 py-12">
        <h3 className="mb-2 text-[31px] leading-[1.1] font-extrabold tracking-tight">This book isn't here</h3>
        <p className="mb-5 text-muted-foreground">
          It may have been deleted, or this browser's data was cleared. If this link came from another device, it only
          works there: open the book on that device and choose Aa → Continue on another device instead.
        </p>
        <Button asChild className="rounded-full font-bold">
          <Link to="/">Back to library</Link>
        </Button>
      </div>
    </div>
  )
}

function Feed({
  meta,
  chapters,
  saved,
}: {
  meta: BookMeta
  chapters: Chapter[]
  saved: Saved
}) {
  const prefs = usePrefs()
  const segs = useMemo(() => buildSegments(chapters), [chapters])
  const { posts, total } = useMemo(() => buildPosts(segs, prefs.len), [segs, prefs.len])

  const [tab, setTab] = useState<Tab>('feed')
  const [likes, setLikes] = useState(() => new Set(saved.likes))
  const [marks, setMarks] = useState(() => new Set(saved.marks))
  // notes saved before they could be reordered are in the order they were written; put those in book order
  const [notes, setNotes] = useState<Note[]>(() =>
    saved.notesCustom ? (saved.notes ?? []) : sortByBook(saved.notes ?? [], segs),
  )
  const notesCustom = useMemo(() => !inBookOrder(notes, segs), [notes, segs])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [card, setCard] = useState<CardRequest | null>(null)
  const [flash, setFlash] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [cur, setCur] = useState(() => postIndexOfSeg(posts, saved.seg))
  const [atEnd, setAtEnd] = useState(false)
  const [rendered, setRendered] = useState(() => cur + 12)
  /** At the very end of the book. */
  const bottom = atEnd && rendered >= posts.length

  const author: Author = useMemo(
    () => ({
      title: meta.title,
      avatar: meta.avatar,
      handle: handleOf(meta.author),
      book: meta.id,
    }),
    [meta],
  )
  const cardBook = useMemo(
    () => ({ title: meta.title, author: meta.author, cover: meta.cover, avatar: meta.avatar }),
    [meta],
  )

  // notes grouped by the post they belong to at the current post length (arrays stay stable for memoized posts)
  const notesByPost = useMemo(() => {
    const m = new Map<number, Note[]>()
    for (const n of notes) {
      const i = postIndexOfSeg(posts, n.seg)
      m.set(i, [...(m.get(i) ?? []), n])
    }
    return m
  }, [notes, posts])

  const headerRef = useRef<HTMLElement>(null)
  const feedRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const pending = useRef<{ i: number; smooth: boolean } | null>({ i: cur, smooth: false })
  const feedY = useRef(0)

  // latest values for callbacks that must stay stable (so memoized posts don't re-render)
  const live = useRef({ posts, cur, bottom, likes, marks, notes, tab, meta, segs, chapters })
  useLayoutEffect(() => {
    live.current = { posts, cur, bottom, likes, marks, notes, tab, meta, segs, chapters }
  })

  /* ---------- saving ---------- */
  const persist = useCallback(() => {
    const { posts, cur, bottom, likes, marks, notes, meta, segs, chapters } = live.current
    const p = posts[cur]
    if (!p) return
    const custom = !inBookOrder(notes, segs)
    void saveState(
      { id: meta.id, seg: p.s, likes: [...likes], marks: [...marks], notes, ...(custom ? { notesCustom: true } : {}) },
      bottom ? 100 : p.pct,
      previewOf(p, chapters[p.ch]?.title ?? ''),
    )
    publishReading(meta, posts, cur, ch => chapters[ch]?.title ?? '')
  }, [])
  // opening a book is enough to make it the widgets' book
  useEffect(() => {
    const { meta, posts, cur, chapters } = live.current
    publishReading(meta, posts, cur, ch => chapters[ch]?.title ?? '')
  }, [])
  const saveTimer = useRef(0)
  const saveSoon = useCallback(() => {
    clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(persist, 350)
  }, [persist])
  useEffect(() => {
    const flush = () => persist()
    addEventListener('pagehide', flush)
    return () => {
      removeEventListener('pagehide', flush)
      clearTimeout(saveTimer.current)
      flush()
    }
  }, [persist])

  /* ---------- finishing ---------- */
  const wandered = useRef(false) // the reader has scrolled to another post this visit
  const wasBottom = useRef(false)
  useEffect(() => {
    if (bottom === wasBottom.current) return
    wasBottom.current = bottom
    saveSoon()
    // a book marked as not finished opens where it was left, at its end: that isn't finishing it again
    if (!bottom || (takenOff(meta.id) && !wandered.current)) return
    if (markFinished(meta.id)) toast('Book finished', { description: meta.title })
  }, [bottom, meta, saveSoon])

  /* ---------- scrolling ---------- */
  const headerOffset = () => headerRef.current?.getBoundingClientRect().bottom ?? 0

  const scrollToPost = useCallback((i: number, smooth: boolean) => {
    const n = live.current.posts.length
    i = Math.max(0, Math.min(n - 1, i))
    const el = feedRef.current?.children[i] as HTMLElement | undefined
    if (!el) {
      pending.current = { i, smooth }
      setRendered(r => Math.max(r, i + 10))
      return
    }
    const y = el.getBoundingClientRect().top + scrollY - headerOffset() + 1
    scrollTo({ top: y, behavior: smooth && !reduceMotion ? 'smooth' : 'auto' })
  }, [])

  // back on the feed, return to where the reader was, unless a chapter jump is pending
  // (declared before the pending-scroll effect below, which must run after it)
  useLayoutEffect(() => {
    if (tab === 'feed') {
      if (!pending.current) scrollTo(0, feedY.current)
    } else scrollTo(0, 0)
  }, [tab])

  // honour a scroll that had to wait for its post to render
  useLayoutEffect(() => {
    const p = pending.current
    if (!p || tab !== 'feed') return
    const el = feedRef.current?.children[p.i] as HTMLElement | undefined
    if (!el) return
    pending.current = null
    if (p.i === 0) scrollTo(0, 0)
    else scrollTo({ top: el.getBoundingClientRect().top + scrollY - headerOffset() + 1, behavior: 'auto' })
  }, [rendered, posts, tab])

  // the saved post is in place now: a Home preview opening this book can grow into it (lib/morph)
  useLayoutEffect(() => {
    const { meta, cur } = live.current
    bookShown(meta.id, feedRef.current?.children[cur])
  }, [])

  // keep rendering ahead of the viewport, like the original's sentinel loop
  useEffect(() => {
    if (tab !== 'feed' || rendered >= posts.length) return
    const sen = sentinelRef.current
    if (sen && sen.getBoundingClientRect().top < innerHeight + 1500) setRendered(r => Math.min(posts.length, r + 20))
  }, [rendered, posts.length, tab])
  useEffect(() => {
    const sen = sentinelRef.current
    if (!sen) return
    const io = new IntersectionObserver(
      es => {
        if (es.some(e => e.isIntersecting) && live.current.tab === 'feed')
          setRendered(r => Math.min(live.current.posts.length, r + 20))
      },
      { rootMargin: '1500px 0px' },
    )
    io.observe(sen)
    return () => io.disconnect()
  }, [])

  // the furthest passage reached this visit, by segment so a new post length doesn't recount; each step past it counts
  // toward today's streak
  const furthest = useRef(saved.seg)
  const countRead = useCallback((i: number) => {
    const s = live.current.posts[i]?.s ?? -1
    if (s <= furthest.current) return
    furthest.current = s
    const made = notePostRead()
    if (made) celebrate()
    // not over the listening screen, where it would cover the controls
    if (made && !document.querySelector('[data-podcast]'))
      toast(made.count > 1 ? `${made.count}-day streak` : 'Streak started', {
        description: `You read ${made.goal} ${made.goal === 1 ? 'post' : 'posts'} today.`,
      })
  }, [])

  /** Whether time spent on a post is time spent reading it. */
  const measuring = useRef(true)
  // which post is under the header
  useEffect(() => {
    let ticking = false
    const track = () => {
      ticking = false
      if (live.current.tab !== 'feed') return
      const el = document.elementFromPoint(innerWidth / 2, headerOffset() + 16)?.closest<HTMLElement>('[data-feed] [data-i]')
      setAtEnd(innerHeight + scrollY >= document.documentElement.scrollHeight - 4)
      if (!el) return
      const i = Number(el.dataset.i)
      if (i !== live.current.cur) {
        wandered.current = true
        const { posts, cur } = live.current
        // a jump isn't reading
        if (measuring.current && i > cur && i - cur <= 5) paceStep(posts[cur].before, posts[i].before, performance.now())
        else pacePause()
        setCur(i)
        saveSoon()
        countRead(i)
      }
    }
    const onScroll = () => {
      if (ticking) return
      ticking = true
      requestAnimationFrame(track)
    }
    addEventListener('scroll', onScroll, { passive: true })
    return () => removeEventListener('scroll', onScroll)
  }, [saveSoon, countRead])

  /**
   * Puts the reader at post `i` without going by what is on screen, for when the feed is covered, on another tab or
   * behind a locked phone: `track` can't see the post then, and a smooth scroll may not run.
   */
  const follow = useCallback(
    (i: number) => {
      if (live.current.tab === 'feed') scrollToPost(i, false)
      else {
        pending.current = { i, smooth: false }
        setRendered(r => Math.max(r, i + 10))
      }
      if (i === live.current.cur) return
      wandered.current = true
      live.current.cur = i
      setCur(i)
      saveSoon()
      countRead(i)
    },
    [scrollToPost, saveSoon, countRead],
  )

  // a new post length regroups posts: stay on the same passage
  const prevPosts = useRef(posts)
  useLayoutEffect(() => {
    if (prevPosts.current === posts) return
    const idx = postIndexOfSeg(posts, prevPosts.current[live.current.cur]?.s ?? 0)
    prevPosts.current = posts
    setCur(idx)
    pending.current = { i: idx, smooth: false }
    setRendered(idx + 12)
  }, [posts])

  /* ---------- tabs and keys ---------- */
  /* ---------- back to the top of the chapter, and back again ---------- */

  // the first post of each chapter
  const chapterStart = useMemo(() => {
    const m = new Map<number, number>()
    posts.forEach((p, i) => m.has(p.ch) || m.set(p.ch, i))
    return m
  }, [posts])
  /** Where the reader was before going to the chapter's top, by segment; `left` once they have moved up from it. */
  const [backTo, setBackTo] = useState<{ seg: number; left: boolean } | null>(null)
  const goUp = () => {
    const { posts, cur } = live.current
    const top = chapterStart.get(posts[cur]?.ch ?? 0) ?? 0
    setBackTo({ seg: posts[cur].s, left: false })
    scrollToPost(top, true)
  }
  const goBack = () => {
    if (backTo) scrollToPost(postIndexOfSeg(live.current.posts, backTo.seg), true)
    setBackTo(null)
  }
  // the way back goes once it's been taken by scrolling, or after a while
  const curSeg = posts[cur]?.s ?? 0
  if (backTo && !backTo.left && curSeg < backTo.seg) setBackTo({ ...backTo, left: true })
  else if (backTo?.left && curSeg >= backTo.seg) setBackTo(null)
  const backSeg = backTo?.seg
  useEffect(() => {
    if (backSeg === undefined) return
    const t = setTimeout(() => setBackTo(null), 8000)
    return () => clearTimeout(t)
  }, [backSeg])

  const switchTab = useCallback((t: Tab) => {
    if (live.current.tab === t) return
    if (live.current.tab === 'feed') feedY.current = scrollY
    setTab(t)
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && live.current.tab === 'search' && !document.querySelector('[role=dialog]')) {
        switchTab('feed')
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest?.('input,textarea,[role=dialog]')) return
      if (e.key === '/') {
        e.preventDefault()
        switchTab('search')
        return
      }
      if (live.current.tab !== 'feed' || (e.key !== 'j' && e.key !== 'k')) return
      scrollToPost(live.current.cur + (e.key === 'j' ? 1 : -1), true)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [scrollToPost, switchTab])

  /** Opens the feed at post `i` (from chapters, search or a note), optionally flashing it so it is easy to spot. */
  const jumpTo = useCallback((i: number, highlight = false) => {
    pending.current = { i, smooth: false }
    setRendered(r => Math.max(r, i + 10))
    setTab('feed')
    if (highlight) setFlash(i)
  }, [])
  useEffect(() => {
    if (flash === null) return
    const t = setTimeout(() => setFlash(null), 1800)
    return () => clearTimeout(t)
  }, [flash])

  /* ---------- post actions ---------- */
  const onAction = useCallback(
    async (p: Post, action: PostAction) => {
      if (action === 'share') {
        const { meta } = live.current
        const text = plainText(p)
        setCard({ quote: text, copy: `${text}\n\n— ${meta.author}, ${meta.title}` })
        return
      }
      if (action === 'reply') {
        setDraft({ post: p })
        return
      }
      if (action === 'like') setLikes((live.current.likes = toggled(live.current.likes, p)))
      else setMarks((live.current.marks = toggled(live.current.marks, p)))
      persist()
    },
    [persist],
  )

  /* ---------- notes ---------- */
  const setAndSaveNotes = (next: Note[]) => {
    live.current.notes = next
    setNotes(next)
    persist()
  }
  const saveDraft = (text: string, color: Highlight) => {
    if (!draft) return
    const { post, quote, note } = draft
    if (quote || note?.quote) setPref('highlight', color)
    if (note) setAndSaveNotes(notes.map(n => (n.id === note.id ? { ...n, text, ...(n.quote ? { color } : {}) } : n)))
    else {
      const seg = quote ? segOfQuote(post, quote) : post.s
      const added = { id: newId(), seg, text, at: Date.now(), ...(quote ? { quote, color } : {}) }
      setAndSaveNotes(insertByBook(notes, added, segs))
      toast(quote ? 'Quote saved to Notes' : 'Reply saved to Notes')
    }
    setDraft(null)
  }
  const deleteDraft = () => {
    if (!draft?.note) return
    const gone = draft.note
    const was = notes.findIndex(n => n.id === gone.id)
    setAndSaveNotes(notes.filter(n => n.id !== gone.id))
    setDraft(null)
    toast('Note deleted', {
      action: {
        label: 'Undo',
        onClick: () => {
          const rest = live.current.notes
          setAndSaveNotes([...rest.slice(0, was), gone, ...rest.slice(was)])
        },
      },
    })
  }
  const moveNote = (from: number, to: number) => setAndSaveNotes(moved(notes, from, to))
  const sortNotes = () => setAndSaveNotes(sortByBook(notes, segs))
  const editNote = useCallback((n: Note) => {
    const { posts } = live.current
    const post = posts[postIndexOfSeg(posts, n.seg)]
    if (post) setDraft({ post, note: n })
  }, [])

  /* ---------- selecting passages ---------- */
  const { sel, clear: clearSel, word, clearWord, quoteWord } = useSentenceSelect(posts, prefs.define)
  // the selection being made, or else the word being looked up, is drawn in its post
  const marked = sel && !sel.native ? sel : word
  useEffect(() => {
    if (prefs.define) void downloadDictionary()
    else clearWord()
  }, [prefs.define, clearWord])
  useEffect(() => clearWord(), [tab, clearWord])

  /** Saves the selection as a quote straight away; a note can be added from the toast, or later by tapping it. */
  const saveQuote = () => {
    if (!sel) return
    const post = posts[sel.post]
    const note: Note = { id: newId(), seg: segOfQuote(post, sel.quote), quote: sel.quote, color: prefs.highlight, text: '', at: Date.now() }
    setAndSaveNotes(insertByBook(notes, note, segs))
    clearSel()
    vibrateOnce()
    toast('Quote saved', {
      action: { label: 'Add note', onClick: () => setDraft({ post, note }) },
    })
  }
  // toasts sit where the action bar goes (and above it), so starting a selection clears them away
  const selecting = !!sel
  useEffect(() => {
    if (selecting) toast.dismiss()
  }, [selecting])
  useEffect(() => {
    if (!sel) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !draft && clearSel()
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [sel, draft, clearSel])

  /* ---------- read aloud ---------- */
  const [podcast, setPodcast] = useState(false)
  const [sleep, setSleep] = useState<Sleep>(null)
  const speech = useSpeech(
    posts,
    i => {
      if (podcast || live.current.tab !== 'feed' || document.hidden) follow(i)
      else scrollToPost(i, true)
    },
    () => toast('Read aloud stopped', { description: 'This browser could not play its voice.' }),
    // a sleep timer lets the sentence finish, then pauses at the next one
    (from, to) => {
      const { posts } = live.current
      const stop = sleep === 'chapter' ? posts[from]?.ch !== posts[to]?.ch : !!sleep && Date.now() >= sleep.until
      if (stop) setSleep(null)
      return stop
    },
  )
  // the timer ends with the listening
  if (sleep && speech.post === null && !speech.playing) setSleep(null)
  const chapterTitle = chapters[posts[speech.post ?? cur]?.ch ?? 0]?.title ?? ''
  const toggleSpeech = () => {
    if (speech.playing) return speech.pause()
    // one that ran out while paused must not stop this
    if (sleep && sleep !== 'chapter' && Date.now() >= sleep.until) setSleep(null)
    speech.play(speech.post ?? cur)
  }

  /* ---------- podcast mode: read-aloud full screen, minimized to the small player ---------- */
  // opening it can cut a scroll short, and pictures loading underneath can shift the feed: line the feed up with the
  // voice on the way in and out, and when skipping while paused
  const wasPodcast = useRef(false)
  useEffect(() => {
    if (speech.post !== null && (podcast || wasPodcast.current)) follow(speech.post)
    wasPodcast.current = podcast
  }, [podcast, speech.post, follow])
  const expandPodcast = () => {
    toast.dismiss() // toasts float above everything, controls included
    setPodcast(true)
  }
  const openPodcast = () => {
    if (speech.post === null) speech.play(cur)
    expandPodcast()
  }
  /** Stops, and slides back down to the feed at the post that was being read. */
  const stopPodcast = () => {
    const at = speech.post
    speech.stop()
    if (at === null) return
    if (tab === 'feed') scrollToPost(at, false)
    else jumpTo(at)
  }
  // reading ran off the end of the book, or stopped some other way
  if (podcast && speech.post === null && !speech.playing) setPodcast(false)

  /* ---------- auto-scroll: lasts while the book is open; waits while reading aloud, selecting or writing ---------- */
  const [autoScroll, setAutoScroll] = useState<AutoScroll>('off')
  const autoDone = autoScroll === 'flow' ? bottom : bottom || cur >= posts.length - 1
  const autoDoneRef = useRef(autoDone)
  useLayoutEffect(() => {
    autoDoneRef.current = autoDone
  })
  useAutoScroll(autoScroll, tab === 'feed' && speech.post === null && !sel && !draft && !word, {
    step: () => scrollToPost(live.current.cur + 1, true),
    ended: () => autoDoneRef.current,
    onEnd: () => {
      setAutoScroll('off')
      toast('Auto-scroll stopped', { description: 'You reached the end of the book.' })
    },
  })

  const reading = autoScroll === 'off' && speech.post === null && tab === 'feed' && !draft && !sel && !card && !word
  useEffect(() => {
    measuring.current = reading
    pacePause()
    document.addEventListener('visibilitychange', pacePause)
    return () => document.removeEventListener('visibilitychange', pacePause)
  }, [reading])

  const spokenAt = posts[speech.post ?? cur]
  useMediaControls({
    active: speech.post !== null,
    playing: speech.playing,
    title: chapterTitle || meta.title,
    book: meta.title,
    author: meta.author,
    cover: meta.cover,
    at: spokenAt?.before ?? 0,
    total,
    rate: speech.rate,
    onToggle: toggleSpeech,
    onSkip: speech.skip,
    onStop: stopPodcast,
  })

  /* ---------- continue on another device ---------- */
  const [syncing, setSyncing] = useState<SyncPayload | null>(null)
  const openSync = () => {
    persist()
    const { posts, cur, bottom, likes, marks, notes, meta, segs } = live.current
    const p = posts[cur]
    if (!p) return
    const custom = !inBookOrder(notes, segs)
    setSyncing({
      id: meta.id,
      title: meta.title,
      pct: bottom ? 100 : p.pct,
      state: { id: meta.id, seg: p.s, likes: [...likes], marks: [...marks], notes, ...(custom ? { notesCustom: true } : {}) },
    })
  }

  /* ---------- render ---------- */
  const autoBar = autoScroll !== 'off' && tab === 'feed' && speech.post === null && !sel
  const playerBar = speech.post !== null && !sel && !podcast
  const current = posts[cur] ?? posts[0]
  const chapterTop = chapterStart.get(current?.ch ?? 0) ?? 0
  /** Far enough into the chapter that its top is worth a shortcut: the Reading tab grows an arrow. */
  const canGoUp = tab === 'feed' && cur - chapterTop >= 2
  const pct = bottom ? 100 : (current?.pct ?? 0)
  /** Minutes of reading left in this chapter, from the post at the top of the screen. */
  const minsLeft = useMemo(() => {
    const here = posts[cur]
    if (!here) return 0
    let chars = 0
    for (let i = cur; i < posts.length && posts[i].ch === here.ch; i++) chars += posts[i].len
    return minsOf(chars)
  }, [posts, cur])
  const isSample = meta.format === 'sample'
  const { pick } = useImporter()

  return (
    <div className="mx-auto min-h-screen max-w-(--page) min-[601px]:border-x">
      <header
        ref={headerRef}
        className="sticky top-[env(safe-area-inset-top,0px)] z-20 bg-header backdrop-blur-[14px]"
      >
        <div className="flex min-h-[53px] items-center gap-3 py-2 px-safe">
          <Link
            to="/"
            aria-label="Back to library"
            className="-ml-2 grid size-[38px] shrink-0 place-items-center rounded-full hover:bg-accent"
          >
            <ArrowLeft className="size-5" />
          </Link>
          <BookAvatar title={meta.title} avatar={meta.avatar} className="size-8 text-[15px]" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[17px] leading-[22px] font-extrabold">{meta.title}</div>
            <div className="truncate text-[13px] leading-4 text-muted-foreground tabular-nums">
              {pct}% · <span title="Left in this chapter">{minsLeft} min left</span> · {chapters[current?.ch ?? 0]?.title}
            </div>
          </div>
          <button
            aria-label="Search this book"
            title="Search this book (/)"
            onClick={() => switchTab(tab === 'search' ? 'feed' : 'search')}
            className="grid size-[38px] shrink-0 place-items-center rounded-full hover:bg-accent aria-pressed:text-primary"
            aria-pressed={tab === 'search'}
          >
            <Search className="size-5" />
          </button>
          {speechSupported && (
            <button
              aria-label="Read aloud in podcast mode"
              title="Read aloud"
              onClick={openPodcast}
              className="grid size-[38px] shrink-0 place-items-center rounded-full hover:bg-accent aria-pressed:text-primary"
              aria-pressed={speech.post !== null}
            >
              <Headphones className="size-5" />
            </button>
          )}
          <SettingsPopover reader autoScroll={autoScroll} onAutoScroll={setAutoScroll} onSync={openSync} />
        </div>
        {tab === 'search' ? (
          <SearchBox query={query} onQuery={setQuery} onClose={() => switchTab('feed')} />
        ) : (
          <div className="relative flex" role="tablist">
            {TABS.map(([t, label]) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => (t === 'feed' && canGoUp ? goUp() : switchTab(t))}
                aria-label={t === 'feed' && canGoUp ? 'Reading: back to the top of the chapter' : undefined}
                title={t === 'feed' && canGoUp ? 'Back to the top of the chapter' : undefined}
                className="grid h-[53px] flex-1 place-items-center font-medium text-muted-foreground hover:bg-accent aria-selected:font-bold aria-selected:text-foreground"
              >
                <span data-tab-label className="inline-flex items-center py-[15px]">
                  {t === 'feed' && canGoUp && (
                    <ArrowUp className="mr-1 size-4 text-primary duration-200 animate-in fade-in zoom-in-50" />
                  )}
                  {label}
                  {t === 'notes' && notes.length > 0 && (
                    <span className="ml-1 text-[13px] text-muted-foreground tabular-nums">{notes.length}</span>
                  )}
                </span>
              </button>
            ))}
            <TabLine at={PANES.indexOf(tab)} />
          </div>
        )}
        <div className="h-0.5 bg-border">
          <i
            className="block h-full bg-primary transition-[width] duration-200 ease-linear motion-reduce:transition-none"
            style={{ width: pct + '%' }}
          />
        </div>
        {tab === 'feed' && backTo && (
          <button
            onClick={goBack}
            className="absolute top-full left-1/2 mt-3 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-primary py-2 pr-4 pl-3 text-[14px] font-bold whitespace-nowrap text-white shadow-pop duration-300 animate-in fade-in slide-in-from-top-2"
          >
            <ArrowDown className="size-4" />
            Back to where you were
          </button>
        )}
      </header>

      <main>
        <SwipePanes
          panes={PANES}
          value={tab === 'search' ? null : tab}
          onChange={switchTab}
          enabled={tab !== 'search' && !sel && !word}
          keep="feed"
          scrollOf={t => (t === 'feed' ? feedY.current : 0)}
          render={t =>
            t === 'feed' ? (
              <section className="pb-24">
                {isSample && <WelcomePost onOpen={pick} />}
                <div ref={feedRef} data-feed>
                  {posts.slice(0, rendered).map(p => (
                    <PostCard
                      key={`${prefs.len}-${p.i}`}
                      post={p}
                      author={author}
                      liked={isOn(likes, p)}
                      marked={isOn(marks, p)}
                      notes={notesByPost.get(p.i)}
                      simple={prefs.style === 'simple'}
                      speaking={speech.post === p.i}
                      flash={flash === p.i}
                      selA={marked?.post === p.i ? marked.a : undefined}
                      selB={marked?.post === p.i ? marked.b : undefined}
                      onAction={onAction}
                      onNote={editNote}
                    />
                  ))}
                </div>
                <div ref={sentinelRef} className="h-px" />
                {rendered >= posts.length && (
                  <div className="px-4 pt-10 pb-30 text-center text-muted-foreground">
                    <strong className="mb-1 block text-xl text-foreground">You're all caught up</strong>
                    That was the last post in the book.
                  </div>
                )}
              </section>
            ) : t === 'chapters' ? (
              <ChapterList chapters={chapters} posts={posts} current={current?.ch ?? 0} left={bottom ? 0 : posts.slice(cur).reduce((n, p) => n + p.len, 0)} onOpen={i => jumpTo(i)} />
            ) : t === 'saved' ? (
              <SavedList posts={posts} author={author} likes={likes} marks={marks} onAction={onAction} />
            ) : (
              <NotesList
                notes={notes}
                custom={notesCustom}
                posts={posts}
                author={author}
                onOpen={n => jumpTo(postIndexOfSeg(posts, n.seg), true)}
                onEdit={editNote}
                onMove={moveNote}
                onSort={sortNotes}
              />
            )
          }
        />

        {tab === 'search' && (
          <SearchResults
            segs={segs}
            query={deferredQuery}
            chapters={chapters}
            onOpen={seg => jumpTo(postIndexOfSeg(posts, seg), true)}
          />
        )}
      </main>

      {sel && !sel.dragging && !draft && (
        <SelectionBar
          quote={sel.quote}
          count={sel.count}
          onSave={saveQuote}
          onNote={() => {
            setDraft({ post: posts[sel.post], quote: sel.quote })
            clearSel()
          }}
          onCopy={async () => {
            const ok = await copyText(`“${sel.quote}”\n\n— ${meta.author}, ${meta.title}`)
            toast(ok ? 'Copied to clipboard' : 'Copying is not available here')
            clearSel()
          }}
          onImage={() => {
            setCard({ quote: sel.quote })
            clearSel()
          }}
          onClose={clearSel}
        />
      )}

      {autoBar && (
        <AutoScrollBar mode={autoScroll} onMode={setAutoScroll} />
      )}

      {playerBar && (
        <Player
          playing={speech.playing}
          rate={speech.rate}
          label={chapterTitle}
          onToggle={toggleSpeech}
          onStop={speech.stop}
          onRate={speech.setRate}
          onExpand={expandPodcast}
        />
      )}

      <SyncDialog payload={syncing} onClose={() => setSyncing(null)} />

      <Podcast
        open={podcast}
        playing={speech.playing}
        post={speech.post}
        chunk={speech.chunk}
        posts={posts}
        rate={speech.rate}
        meta={meta}
        chapter={chapterTitle}
        sleep={sleep}
        onSleep={setSleep}
        onToggle={toggleSpeech}
        onSkip={speech.skip}
        onRate={speech.setRate}
        onMinimize={() => setPodcast(false)}
        onStop={stopPodcast}
      />

      <WordTip word={word} speak={speechSupported && speech.post === null} onClose={clearWord} onQuote={quoteWord} />

      <NoteComposer
        draft={draft}
        author={author}
        onClose={() => setDraft(null)}
        onSave={saveDraft}
        onDelete={deleteDraft}
        onImage={quote => setCard({ quote })}
      />

      <QuoteCardSheet card={card} book={cardBook} onClose={() => setCard(null)} />
    </div>
  )
}

/**
 * What to do with a selected passage, docked at the bottom where a thumb reaches it. Big targets; the mouse-down is
 * swallowed so clicking a button doesn't collapse a mouse selection before the click lands.
 */
function SelectionBar({
  quote,
  count,
  onSave,
  onNote,
  onCopy,
  onImage,
  onClose,
}: {
  quote: string
  count: number
  onSave: () => void
  onNote: () => void
  onCopy: () => void
  onImage: () => void
  onClose: () => void
}) {
  const { highlight } = usePrefs()
  const btn =
    'flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[13px] font-bold active:scale-[0.97] transition-transform'
  return (
    <div
      data-selbar
      role="toolbar"
      aria-label="Selected passage"
      onMouseDown={e => e.preventDefault()}
      className="fixed inset-x-0 bottom-0 mx-auto max-w-(--page) px-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))] select-none"
      // above sonner's toasts (z-index 999999999), so one that is still fading out can't swallow a tap meant for the bar
      style={{ zIndex: 1_000_000_000 }}
    >
      <div className="rounded-2xl border bg-background p-3 shadow-pop animate-in fade-in-0 slide-in-from-bottom-4">
        <div className="mb-2.5 flex items-start gap-2">
          <p className="line-clamp-2 min-w-0 flex-1 font-read text-[14px] leading-snug text-muted-foreground">
            “{quote}”
          </p>
          <button
            onClick={onClose}
            aria-label="Cancel selection"
            className="-mt-1 -mr-1 grid size-9 shrink-0 place-items-center rounded-full hover:bg-accent"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="mb-2 flex min-h-9 items-center justify-between gap-3">
          <HighlightPicker value={highlight} onChange={h => setPref('highlight', h)} />
          {count > 0 && (
            <p className="touch-only text-right text-[12px] leading-4 text-muted-foreground">
              {count} {count === 1 ? 'word' : 'words'} · tap another to extend
            </p>
          )}
        </div>
        <div className="grid grid-cols-4 gap-2">
          <button onClick={onSave} className={cn(btn, 'bg-primary text-white hover:bg-primary/90')}>
            <Highlighter className="size-5" />
            Save quote
          </button>
          <button onClick={onNote} className={cn(btn, 'bg-secondary hover:bg-accent')}>
            <MessageSquarePlus className="size-5" />
            Add note
          </button>
          <button onClick={onCopy} className={cn(btn, 'bg-secondary hover:bg-accent')}>
            <Copy className="size-5" />
            Copy
          </button>
          <button onClick={onImage} className={cn(btn, 'bg-secondary hover:bg-accent')}>
            <Share className="size-5" />
            Share quote
          </button>
        </div>
      </div>
    </div>
  )
}

function Player({
  playing,
  rate,
  label,
  onToggle,
  onStop,
  onRate,
  onExpand,
}: {
  playing: boolean
  rate: number
  label: string
  onToggle: () => void
  onStop: () => void
  onRate: (r: number) => void
  /** Opens podcast mode. */
  onExpand: () => void
}) {
  const next = RATES[(RATES.indexOf(rate as (typeof RATES)[number]) + 1) % RATES.length]
  return (
    <div
      role="region"
      aria-label="Read aloud"
      className="fixed z-25 flex h-14 items-center gap-1 rounded-full border bg-background pr-2 pl-1.5 shadow-pop"
      style={{
        bottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
        left: 'calc(max(16px, (100vw - var(--page)) / 2 + 16px) + env(safe-area-inset-left, 0px))',
        maxWidth: 'calc(min(100vw, var(--page)) - 32px)',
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
        <span className="min-w-0 flex-1 truncate">
          <b className="block font-bold">{playing ? 'Reading aloud' : 'Paused'}</b>
          <span className="text-muted-foreground">{label}</span>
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

const SPEEDS: Exclude<AutoScroll, 'off'>[] = ['1', '3', '6', 'flow']

/** Shown while auto-scroll is on, in the read-aloud player's place: change its speed or stop it. */
function AutoScrollBar({ mode, onMode }: { mode: Exclude<AutoScroll, 'off'>; onMode: (m: AutoScroll) => void }) {
  const next = SPEEDS[(SPEEDS.indexOf(mode) + 1) % SPEEDS.length]
  const name = (m: AutoScroll) => (m === 'flow' ? 'Flow' : `${m}s`)
  return (
    <div
      role="region"
      aria-label="Auto-scroll"
      className="fixed z-25 flex h-14 items-center gap-1 rounded-full border bg-background pr-2 pl-4 shadow-pop"
      style={{
        bottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
        left: 'calc(max(16px, (100vw - var(--page)) / 2 + 16px) + env(safe-area-inset-left, 0px))',
        maxWidth: 'calc(min(100vw, var(--page)) - 32px)',
      }}
    >
      <b className="min-w-0 flex-1 truncate pr-1 text-[13px] font-bold">Auto-scroll</b>
      <button
        onClick={() => onMode(next)}
        aria-label={`Speed ${name(mode)}, change to ${name(next)}`}
        className="h-9 shrink-0 rounded-full px-2 text-[13px] font-bold tabular-nums hover:bg-accent"
      >
        {name(mode)}
      </button>
      <button
        onClick={() => onMode('off')}
        aria-label="Stop auto-scroll"
        className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-accent"
      >
        <Square className="size-4 fill-current" />
      </button>
    </div>
  )
}

function SearchBox({ query, onQuery, onClose }: { query: string; onQuery: (q: string) => void; onClose: () => void }) {
  return (
    <div className="flex items-center gap-2 pb-3 px-safe">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute top-2.5 left-3.5 size-4 text-muted-foreground" />
        <input
          autoFocus
          type="search"
          value={query}
          onChange={e => onQuery(e.target.value)}
          placeholder="Search this book"
          aria-label="Search this book"
          enterKeyHint="search"
          className="h-9 w-full rounded-full border border-transparent bg-secondary pr-4 pl-10 outline-none focus:border-primary focus:bg-background"
        />
      </div>
      <button
        onClick={onClose}
        aria-label="Close search"
        className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-accent"
      >
        <X className="size-5" />
      </button>
    </div>
  )
}

function SearchResults({
  segs,
  query,
  chapters,
  onOpen,
}: {
  segs: Segment[]
  query: string
  chapters: Chapter[]
  onOpen: (seg: number) => void
}) {
  const { hits, total, length } = useMemo(() => searchBook(segs, query), [segs, query])
  if (length < 2) return null
  if (!hits.length)
    return (
      <div className="mx-auto max-w-[420px] px-8 py-12">
        <h3 className="mb-2 text-[31px] leading-[1.1] font-extrabold tracking-tight break-words">
          No results for “{query.trim()}”
        </h3>
        <p className="text-muted-foreground">Try a different spelling or a shorter phrase.</p>
      </div>
    )
  return (
    <section className="pb-24">
      <p className="border-b py-3 text-[13px] text-muted-foreground px-safe">
        {total} {total === 1 ? 'result' : 'results'}
        {total > hits.length && `, showing the first ${hits.length}`}
      </p>
      {hits.map(h => {
        const from = Math.max(0, h.at - 80)
        const to = Math.min(h.text.length, h.at + length + 140)
        return (
          <button
            key={`${h.seg}-${h.at}`}
            onClick={() => onOpen(h.seg)}
            className="grid w-full gap-0.5 border-b py-3 text-left px-safe hover:bg-hover"
          >
            <span className="truncate text-[13px] text-muted-foreground">{chapters[h.ch]?.title}</span>
            <span className="font-read text-[15px] leading-normal">
              {from > 0 && '…'}
              {h.text.slice(from, h.at)}
              <mark className="rounded-[3px] bg-primary/20 px-0.5 font-bold text-inherit">
                {h.text.slice(h.at, h.at + length)}
              </mark>
              {h.text.slice(h.at + length, to)}
              {to < h.text.length && '…'}
            </span>
          </button>
        )
      })}
    </section>
  )
}

/**
 * Notes in book order, or in the reader's own order once they drag one by its handle. The handle is the only part that
 * grabs, so the rest of each note still scrolls the list and opens as before.
 */
function NotesList({
  notes,
  custom,
  posts,
  author,
  onOpen,
  onEdit,
  onMove,
  onSort,
}: {
  notes: Note[]
  /** Not in book order. */
  custom: boolean
  posts: Post[]
  author: Author
  onOpen: (n: Note) => void
  onEdit: (n: Note) => void
  onMove: (from: number, to: number) => void
  onSort: () => void
}) {
  const { listRef, handle, style, dragging } = useReorder<HTMLDivElement>(onMove)
  if (!notes.length)
    return (
      <div className="mx-auto max-w-[420px] px-8 py-12">
        <h3 className="mb-2 text-[31px] leading-[1.1] font-extrabold tracking-tight">No notes yet</h3>
        <p className="text-muted-foreground">
          <span className="touch-only">Hold a word and drag to save a quote, or tap reply to write a note.</span>
          <span className="touch-hide">Select words to save a quote, or click reply to write a note.</span>
        </p>
      </div>
    )
  return (
    <section className="pb-24">
      <div className="flex min-h-11 items-center gap-2 border-b py-1 px-safe text-[13px] text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">
          {notes.length} {notes.length === 1 ? 'note' : 'notes'} · {custom ? 'your order' : 'in book order'}
        </span>
        {custom && (
          <button
            onClick={onSort}
            className="-mr-2 inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-bold text-primary hover:bg-primary/10"
          >
            <ArrowDownUp className="size-4" />
            Sort by book order
          </button>
        )}
      </div>
      <div ref={listRef}>
      {notes.map((n, i) => {
        const post = posts[postIndexOfSeg(posts, n.seg)]
        const text = post ? plainText(post) : ''
        return (
          <PostShell
            key={n.id}
            author={{ title: 'You', handle: '@you' }}
            avatar={<YouAvatar />}
            time={ago(n.at)}
            style={style(i)}
            className={cn(dragging === i && 'bg-background shadow-pop hover:bg-background')}
            aside={
              notes.length > 1 && (
                <button
                  {...handle(i, notes.length)}
                  aria-label="Move note. Drag, or use the arrow keys."
                  title="Drag to reorder"
                  className="grid size-10 cursor-grab place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground active:cursor-grabbing"
                >
                  <GripVertical className="size-5" />
                </button>
              )
            }
          >
            {n.text && (
              <button onClick={() => onEdit(n)} className="block w-full text-left" aria-label="Edit note">
                <p className="mt-0.5 text-[15px] whitespace-pre-wrap break-words">{n.text}</p>
              </button>
            )}
            <button
              onClick={() => onOpen(n)}
              className="mt-3 mb-2 block w-full rounded-2xl border p-3 text-left hover:bg-hover"
              aria-label="Read this passage in the book"
            >
              <span className="mb-1 flex min-w-0 items-center gap-1.5">
                <BookAvatar title={author.title} avatar={author.avatar} className="size-5 text-[10px]" />
                <b className="truncate text-[15px] font-bold">{author.title}</b>
                <span className="shrink-0 text-muted-foreground">· {post ? `${post.pct}%` : ''}</span>
              </span>
              <span className="line-clamp-4 font-read text-[15px] leading-normal">
                {n.quote ? <QuoteMark text={n.quote} color={n.color} /> : text}
              </span>
            </button>
            <div className="mb-2 -ml-2 flex">
              <button
                onClick={() => onEdit(n)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-2 text-[13px] font-bold text-muted-foreground hover:bg-primary/10 hover:text-primary"
              >
                {n.text ? <Pencil className="size-4" /> : <MessageSquarePlus className="size-4" />}
                {n.text ? 'Edit note' : 'Add a note'}
              </button>
            </div>
          </PostShell>
        )
      })}
      </div>
    </section>
  )
}

function WelcomePost({ onOpen }: { onOpen: () => void }) {
  return (
    <PostShell
      author={{ title: 'DoomReader', handle: '@doomreader' }}
      avatar={
        <span className="relative z-[1] grid size-10 place-items-center rounded-full bg-primary text-lg font-bold text-white">
          d
        </span>
      }
      context={
        <div className="mb-0.5 flex items-center gap-1.5 text-[13px] font-bold text-muted-foreground">
          <PinIcon className="size-3.5" />
          Pinned
        </div>
      }
    >
      <div className="post-text">
        <p>
          Add your own book to read it as a feed.
          <span className="touch-only"> Hold a word and drag to quote it.</span>
          <span className="touch-hide"> Select words to quote them. Press j and k to move between posts.</span>
        </p>
        <p>Here are two chapters of Pride and Prejudice to try.</p>
      </div>
      <button
        onClick={onOpen}
        className="mt-2.5 mb-3 inline-flex min-h-9 items-center rounded-full bg-pill px-4 font-bold text-pill-foreground hover:opacity-90"
      >
        Add a book
      </button>
    </PostShell>
  )
}

function ChapterList({
  chapters,
  posts,
  current,
  left,
  onOpen,
}: {
  chapters: Chapter[]
  posts: Post[]
  current: number
  /** Characters left in the book. */
  left: number
  onOpen: (postIndex: number) => void
}) {
  const stats = useMemo(() => {
    const st = chapters.map(() => ({ posts: 0, len: 0, first: -1 }))
    for (const p of posts) {
      const s = st[p.ch]
      if (s.first < 0) s.first = p.i
      s.posts++
      s.len += p.len
    }
    return st
  }, [chapters, posts])

  return (
    <section>
      {left > 0 && (
        <p className="border-b py-3 text-[13px] text-muted-foreground px-safe">{fmtMins(minsOf(left))} left in the book</p>
      )}
      {chapters.map((c, i) => (
        <button
          key={i}
          onClick={() => onOpen(Math.max(0, stats[i].first))}
          className="grid w-full gap-0.5 border-b py-3 text-left px-safe hover:bg-hover"
        >
          <span className="text-[13px] text-muted-foreground">
            {i + 1} of {chapters.length}
            {i === current && (
              <>
                {' · '}
                <b className="font-bold text-primary">Reading now</b>
              </>
            )}
          </span>
          <span className="text-[15px] font-bold">{c.title}</span>
          <span className="text-[13px] text-muted-foreground">
            {fmtMins(minsOf(stats[i].len))} · {stats[i].posts}{' '}
            {stats[i].posts === 1 ? 'post' : 'posts'}
          </span>
        </button>
      ))}
    </section>
  )
}

function SavedList({
  posts,
  author,
  likes,
  marks,
  onAction,
}: {
  posts: Post[]
  author: Author
  likes: Set<number>
  marks: Set<number>
  onAction: (p: Post, a: PostAction) => void
}) {
  const { style } = usePrefs()
  const list = posts.filter(p => isOn(likes, p) || isOn(marks, p))
  if (!list.length)
    return (
      <div className="mx-auto max-w-[420px] px-8 py-12">
        <h3 className="mb-2 text-[31px] leading-[1.1] font-extrabold tracking-tight">Nothing saved yet</h3>
        <p className="text-muted-foreground">
          Posts you like or bookmark show up here.
        </p>
      </div>
    )
  return (
    <section className="pb-24">
      {list.map(p => (
        <PostCard
          key={p.i}
          post={p}
          author={author}
          liked={isOn(likes, p)}
          marked={isOn(marks, p)}
          solo
          simple={style === 'simple'}
          onAction={onAction}
        />
      ))}
    </section>
  )
}
