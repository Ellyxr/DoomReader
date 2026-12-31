import { useRef, useState } from 'react'
import { Link, Minus, Plus, ScanQrCode, Smartphone } from 'lucide-react'
import { Popover as PopoverPrimitive } from 'radix-ui'
import { toast } from 'sonner'

import { ColorDots } from '@/components/ColorDots'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { clampSize, FONT_SIZE, setPref, usePrefs, type Prefs } from '@/hooks/prefs'
import type { AutoScroll } from '@/hooks/useAutoScroll'
import { ACCENTS } from '@/lib/accents'
import { downloadDictionary, useDictStatus } from '@/lib/dictionary'
import { addCustomFont, FONT_ACCEPT, removeCustomFont, useCustomFont } from '@/lib/fonts'
import { MAX_GOAL, setGoal, useStreak } from '@/lib/streak'
import { MAX_SHORTCUTS, useShortcuts } from '@/lib/shortcuts'
import { canBadge } from '@/lib/widgets'

type Choice = Exclude<keyof Prefs, 'define' | 'tabBook' | 'size' | 'streakBadge' | 'view' | 'paper' | 'highlight' | 'sort' | 'accent'>
type Option<K extends Choice> = [Prefs[K], string]

const SECTIONS: { [K in Choice]: { title: string; options: Option<K>[] } } = {
  theme: {
    title: 'Appearance',
    options: [
      ['light', 'Light'],
      ['sepia', 'Sepia'],
      ['dark', 'Dark'],
      ['system', 'Auto'],
    ],
  },
  spacing: {
    title: 'Line spacing',
    options: [
      ['tight', 'Tight'],
      ['normal', 'Normal'],
      ['loose', 'Loose'],
    ],
  },
  style: {
    title: 'Post style',
    options: [
      ['x', 'X style'],
      ['simple', 'Simple'],
    ],
  },
  align: {
    title: 'Alignment',
    options: [
      ['left', 'Left'],
      ['justify', 'Justified'],
    ],
  },
  width: {
    title: 'Page width',
    options: [
      ['s', 'Narrow'],
      ['m', 'Medium'],
      ['l', 'Wide'],
    ],
  },
  len: {
    title: 'Post length',
    options: [
      ['s', 'Short'],
      ['m', 'Medium'],
      ['l', 'Long'],
    ],
  },
  font: {
    title: 'Typeface',
    options: [
      ['sans', 'Sans'],
      ['serif', 'Serif'],
      ['custom', 'Custom'],
    ],
  },
}

/** A titled row of pills, one of which is chosen. */
function Pills<V extends string>({
  title,
  options,
  value,
  onChange,
}: {
  title: string
  options: [V, string, boolean?][]
  value: V
  onChange: (v: V) => void
}) {
  const at = options.findIndex(([v]) => v === value)
  return (
    <div>
      <h4 className="mb-1 text-[13px] leading-4 font-bold text-muted-foreground">{title}</h4>
      <ToggleGroup
        type="single"
        value={value}
        onValueChange={v => v && onChange(v as V)}
        className="relative w-full gap-1"
        aria-label={title}
      >
        {/* behind the chosen one; all are the same width, 4px apart */}
        {at >= 0 && (
          <i
            aria-hidden
            className="pill-slide absolute inset-y-0 left-0 rounded-full bg-pill"
            style={{
              width: `calc((100% - ${(options.length - 1) * 4}px) / ${options.length})`,
              transform: `translateX(calc(${at} * (100% + 4px)))`,
            }}
          />
        )}
        {options.map(([value, label, disabled]) => (
          <ToggleGroupItem
            key={value}
            value={value}
            disabled={disabled}
            className="relative h-auto rounded-full border px-1 py-1 text-sm font-normal hover:bg-accent hover:text-foreground data-[state=on]:border-transparent data-[state=on]:bg-transparent data-[state=on]:font-bold data-[state=on]:text-pill-foreground"
          >
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}

function Segmented<K extends Choice>({ k }: { k: K }) {
  const prefs = usePrefs()
  const { title, options } = SECTIONS[k]
  return <Pills title={title} options={options} value={prefs[k]} onChange={v => setPref(k, v)} />
}

const ACCENT_DOTS = ACCENTS.map(([k, name]) => [k, name, k === 'own' ? 'bg-(--own)' : `bg-(--tint) tint-${k}`] as const)

function AccentPicker() {
  const { accent } = usePrefs()
  return (
    <div>
      <h4 className="text-[13px] leading-4 font-bold text-muted-foreground">Accent colour</h4>
      <ColorDots label="Accent colour" options={ACCENT_DOTS} value={accent} onChange={v => setPref('accent', v)} />
    </div>
  )
}

/** Posts a day for the streak, typed or stepped. Days already read keep the goal they had. */
function GoalStepper() {
  const { goal } = useStreak()
  // what is being typed, which may be nothing yet; each number in it is saved as it is typed
  const [draft, setDraft] = useState<string | null>(null)
  const step = 'grid size-8 shrink-0 place-items-center rounded-full border hover:bg-accent disabled:opacity-40'
  return (
    <div className="flex items-center gap-2" role="group" aria-label="Daily goal">
      <span className="flex-1 text-[15px] leading-5">Daily goal</span>
      <button aria-label="Fewer posts a day" className={step} disabled={goal <= 1} onClick={() => setGoal(goal - 1)}>
        <Minus className="size-4" />
      </button>
      <label className="flex items-center gap-1.5 text-[15px]">
        {/* 16px: iPhones zoom the page in on anything smaller */}
        <input
          type="text"
          inputMode="numeric"
          enterKeyHint="done"
          autoComplete="off"
          maxLength={String(MAX_GOAL).length}
          aria-label="Posts a day"
          value={draft ?? goal}
          onFocus={e => e.target.select()}
          onChange={e => {
            const typed = e.target.value.replace(/\D/g, '')
            setDraft(typed)
            if (+typed >= 1) setGoal(+typed)
          }}
          onBlur={() => setDraft(null)}
          onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
          className="h-8 w-12 rounded-lg border bg-transparent text-center text-base tabular-nums outline-none focus:border-primary"
        />
        <span aria-hidden>{goal === 1 ? 'post' : 'posts'}</span>
      </label>
      <button aria-label="More posts a day" className={step} disabled={goal >= MAX_GOAL} onClick={() => setGoal(goal + 1)}>
        <Plus className="size-4" />
      </button>
    </div>
  )
}

/**
 * Text size: a slider for big jumps, A buttons for one step at a time. The posts behind the popover change as it
 * moves, so they are the preview.
 */
const percent = (size: number) => Math.round((size / FONT_SIZE.default) * 100)

function TextSize() {
  const { size } = usePrefs()
  const set = (n: number) => setPref('size', clampSize(n))
  const step = 'grid size-8 shrink-0 place-items-center rounded-full border font-bold hover:bg-accent disabled:opacity-40'
  return (
    <div>
      <div className="flex items-baseline justify-between leading-4">
        <h4 id="text-size" className="text-[13px] font-bold text-muted-foreground">
          Text size
        </h4>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {size !== FONT_SIZE.default && (
            <>
              <button className="font-bold text-primary hover:underline" onClick={() => set(FONT_SIZE.default)}>
                Reset
              </button>
              {' · '}
            </>
          )}
          {percent(size)}%
        </span>
      </div>
      <div className="flex items-center gap-2.5">
        <button
          aria-label="Smaller text"
          className={`${step} text-[12px]`}
          disabled={size <= FONT_SIZE.min}
          onClick={() => set(size - 1)}
        >
          A
        </button>
        <input
          type="range"
          min={FONT_SIZE.min}
          max={FONT_SIZE.max}
          value={size}
          onChange={e => set(+e.target.value)}
          aria-labelledby="text-size"
          aria-valuetext={`${percent(size)}%`}
          className="h-8 min-w-0 flex-1 cursor-pointer accent-primary"
        />
        <button
          aria-label="Larger text"
          className={`${step} text-[18px]`}
          disabled={size >= FONT_SIZE.max}
          onClick={() => set(size + 1)}
        >
          A
        </button>
      </div>
    </div>
  )
}

const AUTO_SCROLL: [AutoScroll, string][] = [
  ['off', 'Off'],
  ['1', '1s'],
  ['3', '3s'],
  ['6', '6s'],
  ['flow', 'Flow'],
]

/** Sans, Serif or a font the reader uploaded, with the upload itself. Custom can be picked once there is one. */
function TypefacePicker() {
  const { font } = usePrefs()
  const custom = useCustomFont()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const options: [Prefs['font'], string, boolean?][] = SECTIONS.font.options.map(([v, label]) =>
    v === 'custom' ? [v, 'Custom', !custom] : [v, label],
  )
  const upload = async (file: File) => {
    setBusy(true)
    try {
      await addCustomFont(file)
      setPref('font', 'custom')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not use that font.', { description: file.name })
    } finally {
      setBusy(false)
    }
  }
  const link = 'font-bold text-primary hover:underline disabled:opacity-50'
  return (
    <div>
      <Pills title="Typeface" options={options} value={font} onChange={v => setPref('font', v)} />
      <p className="mt-1 text-[13px] leading-4 text-muted-foreground">
        {custom ? (
          <>
            Custom: <span className="text-foreground">{custom.name}</span> ·{' '}
            <button className={link} disabled={busy} onClick={() => input.current?.click()}>
              Change
            </button>{' '}
            ·{' '}
            <button
              className={link}
              onClick={() =>
                void removeCustomFont().then(() => {
                  if (font === 'custom') setPref('font', 'sans')
                })
              }
            >
              Remove
            </button>
          </>
        ) : (
          <button className={link} disabled={busy} onClick={() => input.current?.click()}>
            {busy ? 'Loading font…' : 'Upload a font'}
          </button>
        )}
      </p>
      <input
        ref={input}
        type="file"
        accept={FONT_ACCEPT}
        hidden
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) void upload(f)
          e.target.value = ''
        }}
      />
    </div>
  )
}

/** The switch for looking words up, with how the offline dictionary's download is going. */
function DefineSwitch() {
  const { define } = usePrefs()
  const dict = useDictStatus()
  const note =
    dict.state === 'loading'
      ? `Downloading dictionary… ${dict.done}%`
      : dict.state === 'error'
        ? "Couldn't download the dictionary. Words you look up while online still work."
        : null
  return (
    <div>
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span className="text-[15px] leading-5">Hold a word for its meaning</span>
        <Switch
          checked={define}
          onCheckedChange={on => {
            setPref('define', on)
            if (on) void downloadDictionary()
          }}
        />
      </label>
      {define && note && <p className="mt-1 text-[13px] leading-4 text-muted-foreground">{note}</p>}
    </div>
  )
}

function PaperSwitch() {
  const { paper } = usePrefs()
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <span className="text-[15px] leading-5">Paper texture</span>
      <Switch checked={paper} onCheckedChange={on => setPref('paper', on)} />
    </label>
  )
}

/** Whether the browser tab shows the book read last, instead of DoomReader. */
function TabBookSwitch() {
  const { tabBook } = usePrefs()
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <span className="text-[15px] leading-5">Book title in browser tab</span>
      <Switch checked={tabBook} onCheckedChange={on => setPref('tabBook', on)} />
    </label>
  )
}

/** Whether the streak shows on the installed app's icon. Only where the browser can badge icons. */
function StreakBadgeSwitch() {
  const { streakBadge } = usePrefs()
  if (!canBadge()) return null
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <span className="text-[15px] leading-5">Streak on app icon</span>
      <Switch checked={streakBadge} onCheckedChange={on => setPref('streakBadge', on)} />
    </label>
  )
}

const ROW =
  'flex items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left text-[15px] hover:bg-accent disabled:pointer-events-none disabled:opacity-50'

/** Home and Library's actions: picking up a book from another device, and adding a link shortcut. */
function LibraryActions({ onScan, onAddShortcut }: { onScan?: () => void; onAddShortcut?: () => void }) {
  const used = useShortcuts().length
  const full = used >= MAX_SHORTCUTS
  return (
    <div className="-mx-1.5 -mb-1.5 grid border-t pt-1.5">
      {onScan && (
        <PopoverPrimitive.Close onClick={onScan} className={ROW}>
          <ScanQrCode className="size-[18px] shrink-0" />
          Scan a sync code
        </PopoverPrimitive.Close>
      )}
      {onAddShortcut && (
        <PopoverPrimitive.Close onClick={onAddShortcut} disabled={full} className={ROW}>
          <Link className="size-[18px] shrink-0" />
          <span className="flex-1">Add a shortcut link</span>
          <span className="text-[13px] text-muted-foreground tabular-nums">
            {full ? 'Full' : `${used} of ${MAX_SHORTCUTS}`}
          </span>
        </PopoverPrimitive.Close>
      )}
    </div>
  )
}

/**
 * The "Aa" button. Home and Library show the theme, the tab and badge switches, and the scan and shortcut actions;
 * the reader shows the reading settings, plus auto-scroll when given one (it lasts only while the book is open, so it
 * is not a saved pref).
 */
export function SettingsPopover({
  reader = false,
  autoScroll,
  onAutoScroll,
  onSync,
  onScan,
  onAddShortcut,
}: {
  reader?: boolean
  autoScroll?: AutoScroll
  onAutoScroll?: (v: AutoScroll) => void
  /** Opens "Continue on another device". */
  onSync?: () => void
  /** Home and Library: opens the sync code scanner. */
  onScan?: () => void
  /** Home and Library: opens the dialog for a new link shortcut. */
  onAddShortcut?: () => void
}) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label="Settings"
        className="grid size-[38px] shrink-0 place-items-center rounded-full text-[15px] font-bold tracking-tight hover:bg-accent"
      >
        Aa
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        className="grid max-h-(--radix-popover-content-available-height) w-[min(300px,calc(100vw-24px))] gap-2.5 overflow-y-auto overscroll-contain rounded-2xl p-3 shadow-pop"
        collisionPadding={12}
      >
        <Segmented k="theme" />
        <AccentPicker />
        <PaperSwitch />
        {reader ? (
          <>
            <Segmented k="style" />
            <Segmented k="len" />
            <TextSize />
            <Segmented k="spacing" />
            <Segmented k="align" />
            {/* a phone has no width to spare */}
            <div className="max-[640px]:hidden">
              <Segmented k="width" />
            </div>
            <TypefacePicker />
            {autoScroll && onAutoScroll && (
              <Pills title="Auto-scroll" options={AUTO_SCROLL} value={autoScroll} onChange={onAutoScroll} />
            )}
            <DefineSwitch />
            {onSync && (
              <PopoverPrimitive.Close
                onClick={onSync}
                className="-mx-1.5 -mb-1.5 flex items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left text-[15px] hover:bg-accent"
              >
                <Smartphone className="size-[18px] shrink-0" />
                Continue on another device
              </PopoverPrimitive.Close>
            )}
          </>
        ) : (
          <>
            <GoalStepper />
            <TabBookSwitch />
            <StreakBadgeSwitch />
            {(onScan || onAddShortcut) && <LibraryActions onScan={onScan} onAddShortcut={onAddShortcut} />}
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
