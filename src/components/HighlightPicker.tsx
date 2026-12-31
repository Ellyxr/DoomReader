import { ColorDots } from '@/components/ColorDots'
import { hlClass, HIGHLIGHTS, type Highlight } from '@/lib/highlightColors'

const OPTIONS = HIGHLIGHTS.map(([k, name]) => [k, name, `bg-(--hl) ${hlClass(k)}`] as const)

export const HighlightPicker = ({ value, onChange }: { value: Highlight; onChange: (h: Highlight) => void }) => (
  <ColorDots label="Highlight colour" options={OPTIONS} value={value} onChange={onChange} />
)
