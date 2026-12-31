import { cn } from '@/lib/utils'

/** A row of colours to choose from. Each option brings the class that colours its dot. */
export function ColorDots<V extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly (readonly [V, string, string])[]
  value: V
  onChange: (v: V) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="-mx-1.5 flex shrink-0">
      {options.map(([k, name, dot]) => (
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
          <i className={cn('size-6 rounded-full ring-offset-2 ring-offset-background', dot, value === k && 'ring-2 ring-foreground')} />
        </button>
      ))}
    </div>
  )
}
