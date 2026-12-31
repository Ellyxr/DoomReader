import { useEffect, useRef } from 'react'
import { Check } from 'lucide-react'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { pop } from '@/lib/motion'
import { useStreak } from '@/lib/streak'
import { cn } from '@/lib/utils'

/**
 * Today's goal while reading: a ring that fills with each post, around how many have been read, and a tick once the
 * goal is met. A tap says it in words. `white` is for podcast mode's coloured screen.
 */
export function GoalRing({ white, className }: { white?: boolean; className?: string }) {
  const { today, goal, count } = useStreak()
  const part = Math.min(1, today / goal)
  const left = Math.max(0, goal - today)
  const posts = left === 1 ? 'post' : 'posts'

  // each post that counts gives the number a little jump
  const middle = useRef<HTMLSpanElement>(null)
  const was = useRef(today)
  useEffect(() => {
    if (today > was.current && today <= goal) pop(middle.current, null, true)
    was.current = today
  }, [today, goal])

  return (
    <Popover>
      <PopoverTrigger
        data-goal
        aria-label={`Daily goal: ${today} of ${goal} posts`}
        title="Daily goal"
        className={cn(
          'relative grid size-[38px] shrink-0 place-items-center rounded-full',
          white ? 'text-white hover:bg-white/10' : 'hover:bg-accent',
          className,
        )}
      >
        <svg viewBox="0 0 30 30" aria-hidden className="absolute size-[30px] -rotate-90" fill="none" strokeWidth={3}>
          <circle cx="15" cy="15" r="13" className={white ? 'stroke-white/25' : 'stroke-input'} />
          <circle
            cx="15"
            cy="15"
            r="13"
            pathLength={1}
            strokeDasharray="1 1"
            strokeDashoffset={1 - part}
            strokeLinecap="round"
            className={cn('goal-ring', white ? 'stroke-white' : 'stroke-primary', !part && 'opacity-0')}
          />
        </svg>
        <span ref={middle} className="grid text-[12px] leading-none font-bold tabular-nums">
          {left ? today : <Check className={cn('size-4', !white && 'text-primary')} strokeWidth={3} />}
        </span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto rounded-2xl px-4 py-3 shadow-pop" onOpenAutoFocus={e => e.preventDefault()}>
        <p className="font-bold tabular-nums">
          {today} of {goal} {goal === 1 ? 'post' : 'posts'} today
        </p>
        <p className="text-[13px] leading-5 text-muted-foreground">
          {left ? `${left} more ${posts} and today counts` : 'Today counts'}
          {count > 0 && ` · ${count}-day streak`}
        </p>
      </PopoverContent>
    </Popover>
  )
}
