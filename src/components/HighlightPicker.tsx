import { hlClass, HIGHLIGHTS, type Highlight } from '@/lib/highlightColors'
import { cn } from '@/lib/utils'

/** The highlight colours as a row of dots, one of them chosen. */
export function HighlightPicker({ value, onChange }: { value: Highlight; onChange: (h: Highlight) => void }) {
  return (
    <div role="radiogroup" aria-label="Highlight colour" className="-mx-1.5 flex shrink-0">
      {HIGHLIGHTS.map(([k, name]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          aria-label={name}
          title={name}
          onClick={() => onChange(k)}
          className="grid size-9 place-items-center rounded-full"
        >
          <i
            className={cn(
              'size-6 rounded-full bg-(--hl) ring-offset-2 ring-offset-background',
              hlClass(k),
              value === k && 'ring-2 ring-foreground',
            )}
          />
        </button>
      ))}
    </div>
  )
}
