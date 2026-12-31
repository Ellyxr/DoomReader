import { useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { Link } from 'react-router'

import { useDragDown } from '@/hooks/useDragDown'
import { minsLeftIn, fmtMins } from '@/lib/feed'
import { useFinished } from '@/lib/finished'
import { still } from '@/lib/motion'
import { groupOf } from '@/lib/shelves'
import { wordsPerMin } from '@/lib/pace'
import { statsOf, useReadingDays, type StatDay } from '@/lib/streak'
import type { BookMeta } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Posts a day, books finished and time left, opened from the streak. */
export function StatsSheet({ open, books, onClose }: { open: boolean; books: BookMeta[]; onClose: () => void }) {
  const sheet = useDragDown(onClose)
  return (
    <Dialog.Root open={open} onOpenChange={o => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-200 dark:bg-[rgba(91,112,131,0.4)]" />
        <Dialog.Content
          ref={sheet}
          aria-describedby={undefined}
          className="fixed inset-0 z-[51] mx-auto flex w-full flex-col bg-background outline-none data-[state=closed]:animate-out data-[state=closed]:duration-200 data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-bottom data-[state=open]:animate-in data-[state=open]:duration-300 data-[state=open]:ease-out data-[state=open]:slide-in-from-bottom min-[601px]:data-[state=open]:fade-in-0 min-[601px]:data-[state=open]:slide-in-from-bottom-8 motion-reduce:animate-none! min-[601px]:inset-y-auto min-[601px]:top-[5vh] min-[601px]:max-h-[90vh] min-[601px]:max-w-[600px] min-[601px]:rounded-2xl"
        >
          <div className="flex min-h-[53px] shrink-0 items-center gap-2 px-safe pt-[env(safe-area-inset-top)]">
            <Dialog.Close aria-label="Close" className="-ml-2 grid size-10 place-items-center rounded-full hover:bg-accent">
              <X className="size-5" />
            </Dialog.Close>
            <Dialog.Title className="text-[17px] font-bold">Reading stats</Dialog.Title>
          </div>
          <Body books={books} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** A number that counts up to itself when it appears. */
function CountUp({ to, digits = 0 }: { to: number; digits?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const show = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: digits })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || still()) return
    const show = (n: number) => void (el.textContent = n.toLocaleString(undefined, { maximumFractionDigits: digits }))
    let frame = 0
    let start = 0
    const step = (now: number) => {
      start ||= now
      const t = Math.min(1, (now - start) / 700)
      show(to * (1 - (1 - t) ** 3))
      if (t < 1) frame = requestAnimationFrame(step)
    }
    show(0)
    frame = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(frame)
      show(to)
    }
  }, [to, digits])
  return (
    <span ref={ref} className="tabular-nums">
      {show(to)}
    </span>
  )
}

const Figure = ({ value, label, sub }: { value: React.ReactNode; label: string; sub: string }) => (
  <div className="min-w-0 flex-1">
    <div className="text-[31px] leading-9 font-extrabold tracking-tight">{value}</div>
    <div className="font-bold">{label}</div>
    <div className="text-[13px] text-muted-foreground">{sub}</div>
  </div>
)

function Body({ books }: { books: BookMeta[] }) {
  const finished = useFinished()
  const { days, average, span } = statsOf(useReadingDays())
  const done = Object.values(finished).filter(Boolean)
  const year = String(days[29].date.getFullYear())
  const wpm = wordsPerMin()
  const reading = books.filter(b => groupOf(b, finished) === 'Reading')

  return (
    <div className="overflow-y-auto px-safe pb-[calc(20px+env(safe-area-inset-bottom,0px))]">
      <div className="flex gap-4 pt-2 pb-6">
        <Figure
          value={<CountUp to={average} digits={average < 10 ? 1 : 0} />}
          label="posts a day"
          sub={span === 1 ? 'Since today' : `Average over ${span} days`}
        />
        <Figure
          value={<CountUp to={done.length} />}
          label={done.length === 1 ? 'book finished' : 'books finished'}
          sub={`${done.filter(d => d.startsWith(year)).length} this year`}
        />
      </div>
      <DayChart days={days} />
      {reading.length > 0 && (
        <section className="pt-7">
          <div className="mb-1 flex items-baseline justify-between gap-3">
            <h3 className="text-[17px] font-extrabold">Time left</h3>
            {wpm && <span className="text-[13px] text-muted-foreground">Your pace: {wpm} words a minute</span>}
          </div>
          <ul>
            {reading.map(b => {
              const mins = minsLeftIn(b)
              return (
                <li key={b.id} className="border-b last:border-0">
                  <Link to={`/read/${b.id}`} className="flex min-h-12 items-center gap-4 py-2 hover:bg-hover">
                    <span className="min-w-0 flex-1 truncate">{b.title}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">{mins === null ? '…' : fmtMins(mins)}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}

const longDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const shortDay = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
const posts = (n: number) => `${n} ${n === 1 ? 'post' : 'posts'}`

/** A bar for each of the last 30 days. Pointing at one, tapping it, or the arrow keys show its count. */
function DayChart({ days }: { days: StatDay[] }) {
  const [at, setAt] = useState<number | null>(null)
  const most = Math.max(1, ...days.map(d => d.posts))
  const picked = at === null ? null : days[at]
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="text-[17px] font-extrabold">Last 30 days</h3>
        <span aria-live="polite" className="text-[13px] text-muted-foreground tabular-nums">
          {picked ? `${longDay.format(picked.date)}: ${posts(picked.posts)}` : `Most in a day: ${posts(Math.max(...days.map(d => d.posts)))}`}
        </span>
      </div>
      <div
        role="group"
        tabIndex={0}
        aria-label="Posts read each day. Use the arrow keys to go through the days."
        className="flex h-32 items-end border-b border-input"
        onPointerLeave={e => e.pointerType === 'mouse' && setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={e => {
          const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
          if (!by) return
          e.preventDefault()
          setAt(i => Math.max(0, Math.min(days.length - 1, i === null ? days.length - 1 : i + by)))
        }}
      >
        {days.map((d, i) => (
          <div
            key={d.key}
            data-day={d.key}
            // the whole column answers, not just its bar
            className="flex h-full flex-1 items-end px-px"
            onPointerEnter={() => setAt(i)}
            onPointerDown={() => setAt(i)}
          >
            {d.posts > 0 && (
              <i
                className={cn('bar-grow w-full rounded-t bg-primary transition-opacity', at !== null && at !== i && 'opacity-40')}
                style={{ height: `max(3px, ${(d.posts / most) * 100}%)`, animationDelay: `${120 + i * 12}ms` }}
              />
            )}
          </div>
        ))}
      </div>
      <div aria-hidden className="mt-1.5 flex justify-between text-[13px] text-muted-foreground">
        <span>{shortDay.format(days[0].date)}</span>
        <span>Today</span>
      </div>
    </section>
  )
}
