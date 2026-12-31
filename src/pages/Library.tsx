import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Archive,
  ArrowUpDown,
  BookCheck,
  Check,
  ChevronRight,
  Download,
  FileDown,
  FolderPlus,
  ImageOff,
  ImagePlus,
  MoreHorizontal,
  Pencil,
  Search,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Fab } from '@/components/Fab'
import { Home, inProgress } from '@/components/Home'
import { useImporter } from '@/components/Importer'
import { ScanDialog } from '@/components/ScanDialog'
import { SettingsPopover } from '@/components/SettingsPopover'
import { SwipePanes } from '@/components/SwipePanes'
import { ShortcutDialog, Shortcuts, type Editing } from '@/components/Shortcuts'
import { StatsSheet } from '@/components/StatsSheet'
import { cloudLabel, StoragePanel } from '@/components/StoragePanel'
import { SyncDialog } from '@/components/SyncDialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { setPref, usePrefs } from '@/hooks/prefs'
import { useGlide } from '@/hooks/useGlide'
import { useInstallPrompt } from '@/hooks/useInstallPrompt'
import {
  getBook,
  getState,
  listBooks,
  MAX_TITLE,
  onLibraryChange,
  renameBook,
  requestPersistence,
  setChars,
  setCover,
  storageInfo,
  type StorageInfo,
} from '@/lib/db'
import { connect, originalOf, useCloud } from '@/lib/drive/cloud'
import { UNDO_MS } from '@/lib/drive/records'
import { bookChars, fmtMins, minsLeftIn } from '@/lib/feed'
import { markFinished, markUnfinished, useFinished } from '@/lib/finished'
import { EASE, still } from '@/lib/motion'
import { hash } from '@/lib/parse/html'
import { removeBook } from '@/lib/removeBook'
import { shelve, SORTS } from '@/lib/shelves'
import { useReadingDays, useStreak, type DayView } from '@/lib/streak'
import type { SyncPayload } from '@/lib/sync'
import type { BookMeta } from '@/lib/types'
import { cn } from '@/lib/utils'
import { publishLibrary } from '@/lib/widgets'

const FORMAT = { epub: 'EPUB', pdf: 'PDF', mobi: 'MOBI', txt: 'TXT', sample: 'Sample' } as const

function ago(t: number) {
  const m = Math.round((Date.now() - t) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.round(h / 24)
  if (d < 30) return `${d}d ago`
  return new Date(t).toLocaleDateString()
}

function Cover({ book }: { book: BookMeta }) {
  if (book.cover)
    return <img src={book.cover} alt="" className="h-[72px] w-12 shrink-0 rounded-md border object-cover object-top" />
  return (
    <span
      className="grid h-[72px] w-12 shrink-0 place-items-center rounded-md text-xl font-bold text-white"
      style={{ background: `hsl(${hash(book.title) % 360} 42% 30%)` }}
    >
      {(book.title.trim()[0] || 'B').toUpperCase()}
    </span>
  )
}

const dateOf = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

function BookRow({
  book,
  finished,
  onDelete,
  onSync,
  onRename,
}: {
  book: BookMeta
  /** The day it was finished, if it was. */
  finished?: string
  onDelete: (b: BookMeta) => void
  onSync: (b: BookMeta) => void
  onRename: (b: BookMeta) => void
}) {
  const left = book.openedAt ? minsLeftIn(book) : null
  return (
    <div data-glide={book.id} className="press-row relative flex gap-3 border-b py-3 px-safe hover:bg-hover">
      <Cover book={book} />
      <div className="min-w-0 flex-1">
        <Link to={`/read/${book.id}`} className="press-target block truncate font-bold after:absolute after:inset-0">
          {book.title}
        </Link>
        <div className="truncate text-muted-foreground">{book.author}</div>
        <div className="mt-0.5 truncate text-[13px] text-muted-foreground">
          {FORMAT[book.format]} · {book.chapterCount} {book.chapterCount === 1 ? 'chapter' : 'chapters'} ·{' '}
          {book.openedAt ? `Opened ${ago(book.openedAt)}` : 'Not started'}
        </div>
        {finished ? (
          <div className="mt-1 flex items-center gap-1 text-[13px] text-muted-foreground">
            <Check className="size-3.5 text-primary" />
            Finished {dateOf.format(new Date(`${finished}T00:00`))}
          </div>
        ) : book.openedAt ? (
          <div className="mt-2 flex items-center gap-2 text-[13px] text-muted-foreground tabular-nums">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-border">
              <div className="h-full rounded-full bg-primary" style={{ width: `${book.progress}%` }} />
            </div>
            <span className="min-w-9 text-right">
              {book.progress}%{left !== null && ` · ${fmtMins(left)} left`}
            </span>
          </div>
        ) : null}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`More options for ${book.title}`}
          className="relative z-[1] -mr-2 grid size-[34px] shrink-0 place-items-center self-start rounded-full text-muted-foreground hover:bg-primary/10 hover:text-primary"
        >
          <MoreHorizontal className="size-[18px]" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="rounded-xl shadow-pop">
          <DropdownMenuItem onSelect={() => onRename(book)}>
            <Pencil />
            Rename
          </DropdownMenuItem>
          {(!book.cover || book.customCover) && (
            <DropdownMenuItem onSelect={() => pickCover(book)}>
              <ImagePlus />
              {book.customCover ? 'Change cover' : 'Add a cover'}
            </DropdownMenuItem>
          )}
          {book.customCover && (
            <DropdownMenuItem onSelect={() => void setCover(book.id, null)}>
              <ImageOff />
              Remove cover
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onSelect={() => {
              if (finished) markUnfinished(book.id)
              else markFinished(book.id)
            }}
          >
            <BookCheck />
            {finished ? 'Mark as not finished' : 'Mark as finished'}
          </DropdownMenuItem>
          {book.openedAt && (
            <DropdownMenuItem onSelect={() => onSync(book)}>
              <Smartphone />
              Continue on another device
            </DropdownMenuItem>
          )}
          {book.format !== 'sample' && (
            <DropdownMenuItem onSelect={() => void saveOriginal(book)}>
              <FileDown />
              Download original file
            </DropdownMenuItem>
          )}
          <DropdownMenuItem variant="destructive" onSelect={() => onDelete(book)}>
            <Trash2 />
            Delete from library
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

async function deleteWithUndo(b: BookMeta) {
  try {
    const undo = await removeBook(b.id)
    const t = toast(`Deleted ${b.title}`, {
      duration: UNDO_MS,
      action: undo && {
        label: 'Undo',
        onClick: () =>
          void undo().catch(e => {
            console.error(e)
            toast.error(`Could not bring back ${b.title}`, { description: 'Add the file again to get it back.' })
          }),
      },
    })
    // toasts wait while a pointer is over them; Drive doesn't
    setTimeout(() => toast.dismiss(t), UNDO_MS)
  } catch (e) {
    console.error(e)
    toast.error(`Could not delete ${b.title}`)
  }
}

/** Asks for a picture and puts it on the book. */
function pickCover(b: BookMeta) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    try {
      const { thumbnailsFromBlob } = await import('@/lib/parse/images')
      const { cover, avatar } = await thumbnailsFromBlob(file)
      if (!cover || !avatar) throw new Error('empty picture')
      await setCover(b.id, { cover, avatar })
    } catch (e) {
      console.error(e)
      toast.error('Could not use that picture', { description: 'Try a JPEG or PNG.' })
    }
  }
  input.click()
}

/** Downloads the file a book came from. */
async function saveOriginal(b: BookMeta) {
  const t = toast.loading(`Getting the file of ${b.title}…`)
  try {
    const o = await originalOf(b.id)
    if (!o)
      return void toast.error('The original file was not kept', {
        id: t,
        description: 'It was added before DoomReader did that. Add the file again to save it.',
      })
    const { saveFile } = await import('@/lib/backup')
    saveFile(o.file, o.name)
    toast.success('Original file downloaded', { id: t, description: o.name })
  } catch (e) {
    console.error(e)
    toast.error('Could not get the original file', { id: t, description: 'Check your connection and try again.' })
  }
}

/** A new title for a book, with the file's own title one tap away once it has been renamed. `book` is null while closed. */
function RenameDialog({ book, onClose }: { book: BookMeta | null; onClose: () => void }) {
  const [title, setTitle] = useState('')
  const [shownFor, setShownFor] = useState<BookMeta | null>(null)
  // start from the current title each time the dialog opens for a book
  if (book !== shownFor) {
    setShownFor(book)
    if (book) setTitle(book.title)
  }
  const next = title.trim()
  const original = book?.originalTitle

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    if (!book || !next) return
    if (next !== book.title) void renameBook(book.id, next).then(() => toast('Book renamed', { description: next }))
    onClose()
  }

  return (
    <AlertDialog open={!!book} onOpenChange={o => !o && onClose()}>
      <AlertDialogContent className="max-w-[360px] rounded-2xl">
        <form onSubmit={save} className="grid gap-4">
          <AlertDialogHeader>
            <AlertDialogTitle>Rename book</AlertDialogTitle>
            <AlertDialogDescription className="sr-only">
              Only changes the name shown in DoomReader. The file stays as it is.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-1.5">
            <Input
              value={title}
              onChange={e => setTitle(e.target.value)}
              onFocus={e => e.currentTarget.select()}
              maxLength={MAX_TITLE}
              autoFocus
              aria-label="Book title"
              aria-invalid={!next || undefined}
              className="rounded-xl"
            />
            {original && original !== next && (
              <p className="px-1 text-[13px] leading-4 text-muted-foreground">
                Original: <span className="text-foreground">{original}</span> ·{' '}
                <button
                  type="button"
                  className="font-bold text-primary hover:underline"
                  onClick={() => setTitle(original)}
                >
                  Restore
                </button>
              </p>
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel type="button" className="rounded-full">
              Cancel
            </AlertDialogCancel>
            <Button type="submit" className="rounded-full font-bold" disabled={!next || next === book?.title}>
              Save
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Backing up and restoring the whole library as one file. The zip code loads only when it is used. */
function useBackup() {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const backUp = async () => {
    if (busy) return
    setBusy(true)
    const t = toast.loading('Preparing your backup…')
    try {
      const { createBackup, downloadBackup } = await import('@/lib/backup')
      const { blob, count } = await createBackup((a, b) => toast.loading(`Preparing your backup (${a} of ${b})…`, { id: t }))
      downloadBackup(blob)
      toast.success(`Backed up ${count} ${count === 1 ? 'book' : 'books'}`, {
        id: t,
      })
    } catch (e) {
      console.error(e)
      toast.error('Could not make the backup', { id: t, description: e instanceof Error ? e.message : undefined })
    } finally {
      setBusy(false)
    }
  }

  const restore = async (file: File) => {
    setBusy(true)
    const t = toast.loading(`Restoring ${file.name}…`)
    try {
      const { restoreBackup } = await import('@/lib/backup')
      const { added, merged } = await restoreBackup(file, (a, b) => toast.loading(`Restoring (${a} of ${b})…`, { id: t }))
      const parts = [added && `${added} added`, merged && `${merged} already here, notes and marks combined`].filter(Boolean)
      toast.success('Backup restored', { id: t, description: parts.join(' · ') || 'Nothing new in that file.' })
      void requestPersistence()
    } catch (e) {
      console.error(e)
      toast.error(e instanceof Error ? e.message : 'Could not restore that file.', { id: t, description: file.name })
    } finally {
      setBusy(false)
    }
  }

  const field = (
    <input
      ref={input}
      type="file"
      accept=".zip,application/zip"
      hidden
      onChange={e => {
        const f = e.target.files?.[0]
        if (f) void restore(f)
        e.target.value = ''
      }}
    />
  )
  return { busy, backUp, pickRestore: () => input.current?.click(), field }
}

const dayName = new Intl.DateTimeFormat(undefined, { weekday: 'long' })

/** How full today's dot was when last seen, so it fills from there on coming back from a book. */
let seen = { day: '', part: 0 }

/** Today's dot in the streak: fills like a clock as posts are read, and gives a little jump when it is full. */
function TodayDot({ day, goal }: { day: DayView; goal: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const part = Math.min(1, day.posts / goal)
  useEffect(() => {
    const from = seen.day === day.key ? seen.part : 0
    seen = { day: day.key, part }
    if (part <= from || still()) return
    ref.current?.animate({ '--part': [from, part] } as PropertyIndexedKeyframes, { duration: 900, easing: EASE })
    if (part === 1)
      ref.current?.animate([{ scale: 1 }, { scale: 1.45 }, { scale: 1 }], { duration: 420, delay: 700, easing: 'ease-in-out' })
  }, [day.key, part])
  return (
    <span
      ref={ref}
      className="today-dot size-3.5 rounded-full ring-1 ring-border"
      style={{ '--part': part } as React.CSSProperties}
    />
  )
}

/** The last seven days, today last: a full dot for each day that counted, today filling up as posts are read. Opens the stats. */
function StreakStrip({ onOpen }: { onOpen: () => void }) {
  const { count, today, goal, week } = useStreak()
  const days = useReadingDays()
  if (!Object.keys(days).length) return null
  const left = Math.max(0, goal - today)
  const sub = !left
    ? 'Today counts.'
    : today
      ? `${left} more ${left === 1 ? 'post' : 'posts'} today`
      : count
        ? `Read ${goal} posts today to keep it going`
        : `Read ${goal} posts in a day to start a streak`
  return (
    <section aria-label="Reading streak" className="press-row relative flex items-center gap-4 border-b py-3 px-safe hover:bg-hover">
      <div className="min-w-0 flex-1">
        <button onClick={onOpen} aria-label="Reading stats" className="press-target absolute inset-0" />
        <div className="truncate font-bold">{count ? `${count}-day streak` : 'No streak yet'}</div>
        <div className="truncate text-[13px] leading-4 text-muted-foreground">{sub}</div>
      </div>
      <ol className="flex shrink-0 gap-2">
        {week.map(d => (
          <li key={d.key} className="grid justify-items-center gap-1">
            {d.today ? (
              <TodayDot day={d} goal={goal} />
            ) : (
              <span className={cn('size-3.5 rounded-full', d.met ? 'bg-primary' : 'bg-secondary')} />
            )}
            <span
              aria-hidden
              className={cn('text-[11px] leading-none text-muted-foreground', d.today && 'font-bold text-foreground')}
            >
              {d.label}
            </span>
            <span className="sr-only">
              {d.today ? 'Today' : dayName.format(new Date(`${d.key}T00:00`))}:{' '}
              {d.met ? 'counted' : d.today ? `${d.posts} of ${goal} posts` : `${d.posts} ${d.posts === 1 ? 'post' : 'posts'}, not counted`}
            </span>
          </li>
        ))}
      </ol>
      <ChevronRight aria-hidden className="-mr-1 -ml-2 size-4 shrink-0 text-muted-foreground" />
    </section>
  )
}

const TABS = [
  ['home', 'Home'],
  ['library', 'Library'],
] as const

const PANES = TABS.map(([v]) => v)

/** Home and Library, as tabs under the header. The last one picked is where the app opens. */
function ViewTabs() {
  const { view } = usePrefs()
  return (
    <div role="tablist" aria-label="View" className="relative flex">
      {TABS.map(([v, label]) => (
        <button
          key={v}
          role="tab"
          aria-selected={view === v}
          onClick={() => {
            setPref('view', v)
            scrollTo(0, 0)
          }}
          className={cn(
            'relative flex-1 py-3.5 text-[15px] font-medium text-muted-foreground transition-colors hover:bg-accent',
            view === v && 'font-bold text-foreground',
          )}
        >
          {label}
        </button>
      ))}
      {/* slides to the chosen tab, or along with a finger (SwipePanes) */}
      <span
        aria-hidden
        className="tab-line pointer-events-none absolute bottom-0 left-0 grid w-1/2 justify-items-center"
        style={{ '--tab': TABS.findIndex(([v]) => v === view) } as React.CSSProperties}
      >
        <i className="h-1 w-14 rounded-full bg-primary" />
      </span>
    </div>
  )
}

/** The library's groups of books. A component of its own so it starts afresh, without moving, each time it is shown. */
function Shelves({ order, query, children }: { order: string; query: string; children: ReactNode }) {
  const box = useGlide<HTMLDivElement>(order, query)
  return (
    <div ref={box} className="relative">
      {children}
    </div>
  )
}

function SortMenu() {
  const { sort } = usePrefs()
  const name = SORTS.find(([k]) => k === sort)?.[1]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Sort by: ${name}`}
        className="flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-bold hover:bg-accent"
      >
        <ArrowUpDown className="size-4" />
        {name}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="rounded-xl shadow-pop">
        {SORTS.map(([k, label]) => (
          <DropdownMenuItem key={k} onSelect={() => setPref('sort', k)}>
            {label}
            {k === sort && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export default function Library() {
  const { pick, pickFolder } = useImporter()
  const install = useInstallPrompt()
  const [books, setBooks] = useState<BookMeta[] | null>(null)
  const [info, setInfo] = useState<StorageInfo | null>(null)
  const [query, setQuery] = useState('')
  const [toDelete, setToDelete] = useState<BookMeta | null>(null)
  const [toRename, setToRename] = useState<BookMeta | null>(null)
  const [shortcut, setShortcut] = useState<Editing>(null)
  // the app icon's "Scan a sync code" shortcut lands on #/scan with the scanner open
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [scanning, setScanning] = useState(pathname === '/scan')
  const closeScan = () => {
    setScanning(false)
    if (pathname === '/scan') navigate('/', { replace: true })
  }
  const [syncing, setSyncing] = useState<SyncPayload | null>(null)
  const openSync = async (b: BookMeta) => {
    const state = (await getState(b.id)) ?? { id: b.id, seg: 0, likes: [], marks: [] }
    setSyncing({ id: b.id, title: b.title, pct: b.progress, state })
  }
  const backup = useBackup()
  const cloud = useCloud()
  const { view, sort } = usePrefs()
  const finished = useFinished()
  const [stats, setStats] = useState(false)
  // with no books there is nothing to preview: the library's own empty state says what to do
  const home = view === 'home' && !!books?.length

  const refresh = useCallback(() => {
    void listBooks().then(b => {
      setBooks(b)
      publishLibrary(b)
    })
    void storageInfo().then(setInfo)
  }, [])
  useEffect(() => {
    refresh()
    return onLibraryChange(refresh)
  }, [refresh])

  // books added before their length was kept: worked out one at a time, for those that show their time left
  const measured = useRef(new Set<string>())
  useEffect(() => {
    const b = books?.find(b => b.openedAt && b.chars === undefined && !measured.current.has(b.id))
    if (!b) return
    measured.current.add(b.id)
    void getBook(b.id)
      .then(async full => {
        const chars = full ? bookChars(full.chapters) : undefined
        if (chars !== undefined) await setChars(b.id, chars)
        // a new list either way, so the next one is looked at
        setBooks(list => list && list.map(x => (x.id === b.id && chars !== undefined ? { ...x, chars } : x)))
      })
      .catch(console.error)
  }, [books])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!books || !q) return books
    return books.filter(b => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q))
  }, [books, query])

  const shelves = useMemo(() => shelve(shown ?? [], finished, sort), [shown, finished, sort])

  const persist = async () => {
    const ok = await requestPersistence()
    toast(ok ? 'Your library is protected' : 'The browser declined for now', {
      description: ok ? undefined : 'Installing DoomReader as an app usually lets it keep storage.',
    })
    refresh()
  }

  return (
    <div className="mx-auto min-h-screen max-w-(--page) min-[601px]:border-x">
      <header className="sticky top-[env(safe-area-inset-top,0px)] z-20 border-b bg-header backdrop-blur-[14px]">
        <div className="flex min-h-[53px] items-center gap-3 py-2 px-safe">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-[15px] font-bold text-white">
            d
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[17px] leading-[22px] font-extrabold">{home ? 'Home' : 'Library'}</div>
            <div className="truncate text-[13px] leading-4 text-muted-foreground tabular-nums">
              {!books
                ? ' '
                : home
                  ? `${books.filter(b => inProgress(b, finished)).length} in progress`
                  : `${books.length} ${books.length === 1 ? 'book' : 'books'}`}
              {cloud.connected && ` · ${cloudLabel(cloud)}`}
            </div>
          </div>
          {install && (
            <Button size="sm" variant="outline" className="rounded-full font-bold" onClick={install}>
              <Download />
              Install
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Library options"
              className="grid size-[38px] shrink-0 place-items-center rounded-full hover:bg-accent"
            >
              <MoreHorizontal className="size-5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="rounded-xl shadow-pop">
              <DropdownMenuItem onSelect={() => void backup.backUp()} disabled={backup.busy || !books?.length}>
                <Archive />
                Download backup
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={backup.pickRestore} disabled={backup.busy}>
                <Upload />
                Restore backup
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <SettingsPopover onScan={() => setScanning(true)} onAddShortcut={() => setShortcut({ k: 'add' })} />
        </div>
        {!!books?.length && <ViewTabs />}
        {books && books.length > 3 && (
          // folds away on Home instead of vanishing, so the page below doesn't jump
          <div
            inert={home}
            className={cn(
              'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
              home ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr]',
            )}
          >
            <div className="overflow-hidden">
              <div className="flex items-center gap-1 pb-3 px-safe">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
                  <Input
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder="Search your library"
                    aria-label="Search your library"
                    className="rounded-full border-transparent bg-secondary pl-10"
                  />
                </div>
                <SortMenu />
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="pb-28">
        {books && !books.length && (
          <div className="mx-auto max-w-[420px] px-8 py-12">
            <h3 className="mb-2 text-[31px] leading-[1.1] font-extrabold tracking-tight">Your library is empty</h3>
            <p className="mb-5 text-muted-foreground">
              Add EPUB, PDF, MOBI or TXT files. You can pick many at once
              <span className="hidden pointer-fine:inline">, or drop them on this page</span>.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button className="rounded-full font-bold" onClick={pick}>
                Add books
              </Button>
              {pickFolder && (
                <Button variant="outline" className="rounded-full font-bold" onClick={pickFolder}>
                  <FolderPlus />
                  Add a folder
                </Button>
              )}
              {!cloud.connected && (
                <Button variant="outline" className="rounded-full font-bold" onClick={connect}>
                  Restore from Google Drive
                </Button>
              )}
            </div>
          </div>
        )}
        <SwipePanes
          panes={PANES}
          value={home ? 'home' : 'library'}
          onChange={v => {
            setPref('view', v)
            scrollTo(0, 0)
          }}
          enabled={!!books?.length}
          render={pane => (
            <>
              {!!books?.length && (pane === 'home' || !query) && <StreakStrip onOpen={() => setStats(true)} />}
              {pane === 'home' && books ? (
                <Home books={books} onLibrary={() => setPref('view', 'library')} />
              ) : (
                <Shelves order={shelves.map(g => [g.name, ...g.books.map(b => b.id)].join()).join('|')} query={query}>
                  {shelves.map(g => (
                    <section key={g.name} aria-label={g.name}>
                      {shelves.length > 1 && (
                        <h2 data-glide={`group ${g.name}`} className="border-b pt-5 pb-2 text-[17px] leading-5 font-extrabold px-safe">
                          {g.name} <span className="text-[13px] font-normal text-muted-foreground">{g.books.length}</span>
                        </h2>
                      )}
                      {g.books.map(b => (
                        <BookRow
                          key={b.id}
                          book={b}
                          finished={finished[b.id]}
                          onDelete={setToDelete}
                          onSync={b => void openSync(b)}
                          onRename={setToRename}
                        />
                      ))}
                    </section>
                  ))}
                  {shown && books && books.length > 0 && !shown.length && (
                    <p className="px-safe py-8 text-center text-muted-foreground">No books match "{query}".</p>
                  )}
                  <div data-glide="storage">
                    <StoragePanel info={info} onPersist={persist} />
                  </div>
                </Shelves>
              )}
            </>
          )}
        />
        {backup.field}
      </main>

      <AlertDialog open={!!toDelete} onOpenChange={o => !o && setToDelete(null)}>
        <AlertDialogContent className="max-w-[320px] rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this book?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete?.title}, with your place, likes, bookmarks and notes.
              {cloud.connected && " Its Drive copy stays in Drive's trash for 30 days."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full bg-destructive font-bold text-white hover:bg-destructive/90"
              onClick={() => {
                if (toDelete) void deleteWithUndo(toDelete)
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <StatsSheet open={stats} books={books ?? []} onClose={() => setStats(false)} />
      <RenameDialog book={toRename} onClose={() => setToRename(null)} />
      <SyncDialog payload={syncing} onClose={() => setSyncing(null)} />
      <Shortcuts onEdit={s => setShortcut({ k: 'edit', s })} />
      <Fab />
      <ShortcutDialog editing={shortcut} onClose={() => setShortcut(null)} />
      <ScanDialog open={scanning} onClose={closeScan} />
    </div>
  )
}
