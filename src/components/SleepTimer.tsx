import { useEffect, useState } from 'react'
import { Check, Moon } from 'lucide-react'

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

/** When read aloud stops by itself: at a time, or when the chapter ends. */
export type Sleep = { mins: number; until: number } | 'chapter' | null

const MINUTES = [10, 20, 30, 45, 60]

export function SleepTimer({ sleep, onSleep, className }: { sleep: Sleep; onSleep: (s: Sleep) => void; className?: string }) {
  // counts down on the button
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!sleep || sleep === 'chapter') return
    const t = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(t)
  }, [sleep])
  const left = sleep && sleep !== 'chapter' ? Math.min(sleep.mins, Math.max(0, Math.ceil((sleep.until - now) / 60_000))) : 0

  const item = (label: string, on: boolean, pick: () => Sleep) => (
    <DropdownMenuItem key={label} onSelect={() => onSleep(pick())} className="min-h-10">
      {label}
      {on && <Check className="ml-auto" />}
    </DropdownMenuItem>
  )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Sleep timer: ${sleep === 'chapter' ? 'end of chapter' : sleep ? `${left} min left` : 'off'}`}
        title="Sleep timer"
        className={cn(className, 'flex h-11 min-w-11 items-center justify-center gap-1 px-2 text-[13px] font-bold tabular-nums')}
      >
        <Moon className={cn('size-5', sleep && 'fill-current')} />
        {sleep && (sleep === 'chapter' ? 'Ch.' : `${left}m`)}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44 rounded-xl shadow-pop">
        {item('Off', !sleep, () => null)}
        {MINUTES.map(m =>
          item(`${m} minutes`, !!sleep && sleep !== 'chapter' && sleep.mins === m, () => ({
            mins: m,
            until: Date.now() + m * 60_000,
          })),
        )}
        {item('End of chapter', sleep === 'chapter', () => 'chapter')}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
