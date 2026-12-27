import type { Finished } from '@/lib/finished'
import type { BookMeta } from '@/lib/types'

export const SORTS = [
  ['recent', 'Recent'],
  ['title', 'Title'],
  ['author', 'Author'],
  ['progress', 'Progress'],
] as const
export type Sort = (typeof SORTS)[number][0]

const GROUPS = ['Reading', 'Unread', 'Finished'] as const
export type Group = (typeof GROUPS)[number]

export const groupOf = (b: BookMeta, finished: Finished): Group =>
  finished[b.id] ? 'Finished' : b.openedAt ? 'Reading' : 'Unread'

// ignores case and accents, and puts "Book 2" before "Book 10"
const { compare } = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
const recent = (a: BookMeta, b: BookMeta) => (b.openedAt ?? b.addedAt) - (a.openedAt ?? a.addedAt)
const ORDER: Record<Sort, (a: BookMeta, b: BookMeta) => number> = {
  recent,
  title: (a, b) => compare(a.title, b.title) || recent(a, b),
  author: (a, b) => compare(a.author, b.author) || compare(a.title, b.title),
  progress: (a, b) => b.progress - a.progress || recent(a, b),
}

/** The library as its groups, each sorted; empty ones left out. */
export function shelve(books: BookMeta[], finished: Finished, sort: Sort) {
  const sorted = [...books].sort(ORDER[sort] ?? recent)
  return GROUPS.map(name => ({ name, books: sorted.filter(b => groupOf(b, finished) === name) })).filter(
    g => g.books.length,
  )
}
