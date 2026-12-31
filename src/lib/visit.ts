import { toast } from 'sonner'

import { celebrate } from '@/lib/celebrate'
import { notePostRead } from '@/lib/streak'

/**
 * Counting posts toward today's goal, whether read on the page or listened to after leaving it. Each step past the
 * furthest passage reached this visit counts once; by segment, so a new post length doesn't recount.
 */
const furthest = new Map<string, number>()

export const beginVisit = (book: string, seg: number) => void furthest.set(book, seg)

export function readTo(book: string, seg: number) {
  if (seg <= (furthest.get(book) ?? -1)) return
  furthest.set(book, seg)
  const made = notePostRead()
  if (!made) return
  void celebrate()
  // not over the listening screen, where it would cover the controls
  if (!document.querySelector('[data-podcast]'))
    toast(made.count > 1 ? `${made.count}-day streak` : 'Streak started', {
      description: `You read ${made.today} ${made.today === 1 ? 'post' : 'posts'} today.`,
    })
}
