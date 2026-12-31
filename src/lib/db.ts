import { openDB, type DBSchema } from 'idb'

import type { BookImage, BookMeta, Chapter, PostPreview, ReadingState } from '@/lib/types'

/**
 * Everything lives in this browser's IndexedDB. Nothing leaves the device; the library is gone only
 * when the user clears this site's data (or the browser evicts it, which `persist()` guards against).
 */
interface Schema extends DBSchema {
  books: { key: string; value: BookMeta }
  content: { key: string; value: { id: string; chapters: Chapter[] } }
  state: { key: string; value: ReadingState }
  /** Book pictures, keyed "<book id>/<image key>". */
  images: { key: string; value: BookImage & { id: string } }
}

const dbp = openDB<Schema>('doomreader', 2, {
  upgrade(db, oldVersion) {
    if (oldVersion < 1) {
      db.createObjectStore('books', { keyPath: 'id' })
      db.createObjectStore('content', { keyPath: 'id' })
      db.createObjectStore('state', { keyPath: 'id' })
    }
    if (oldVersion < 2) db.createObjectStore('images', { keyPath: 'id' })
  },
})

const imagesOf = (book: string) => IDBKeyRange.bound(`${book}/`, `${book}/￿`)

const CHANGED = 'doomreader:library-changed'
const changed = () => window.dispatchEvent(new Event(CHANGED))

export function onLibraryChange(fn: () => void) {
  window.addEventListener(CHANGED, fn)
  return () => window.removeEventListener(CHANGED, fn)
}

/** Fires each time a place, mark or note is saved; too often to redraw the library for, so apart from the above. */
const SAVED = 'doomreader:book-saved'
const saved = () => window.dispatchEvent(new Event(SAVED))

export function onBookSaved(fn: () => void) {
  window.addEventListener(SAVED, fn)
  return () => window.removeEventListener(SAVED, fn)
}

export async function listBooks() {
  const books = await (await dbp).getAll('books')
  return books.sort((a, b) => (b.openedAt ?? b.addedAt) - (a.openedAt ?? a.addedAt))
}

export async function getBook(id: string) {
  const db = await dbp
  const [meta, content] = await Promise.all([db.get('books', id), db.get('content', id)])
  return meta && content ? { meta, chapters: content.chapters } : null
}

export async function getMeta(id: string) {
  return (await dbp).get('books', id)
}

export async function hasBook(id: string) {
  return (await (await dbp).getKey('books', id)) !== undefined
}

export async function addBook(
  meta: BookMeta,
  chapters: Chapter[],
  images: Record<string, BookImage> = {},
  state?: ReadingState,
) {
  const db = await dbp
  const tx = db.transaction(['books', 'content', 'images', 'state'], 'readwrite')
  const store = tx.objectStore('images')
  await Promise.all([
    tx.objectStore('books').put(meta),
    tx.objectStore('content').put({ id: meta.id, chapters }),
    ...Object.entries(images).map(([k, img]) => store.put({ ...img, id: `${meta.id}/${k}` })),
    state && tx.objectStore('state').put(state),
    tx.done,
  ])
  changed()
}

export async function deleteBook(id: string) {
  const db = await dbp
  const tx = db.transaction(['books', 'content', 'state', 'images'], 'readwrite')
  await Promise.all([
    tx.objectStore('books').delete(id),
    tx.objectStore('content').delete(id),
    tx.objectStore('state').delete(id),
    tx.objectStore('images').delete(imagesOf(id)),
    tx.done,
  ])
  changed()
}

export async function getImage(book: string, key: string) {
  return (await dbp).get('images', `${book}/${key}`)
}

/** Everything stored for one book, for a backup. */
export async function exportBook(id: string) {
  const db = await dbp
  const [meta, content, state, images] = await Promise.all([
    db.get('books', id),
    db.get('content', id),
    db.get('state', id),
    db.getAll('images', imagesOf(id)),
  ])
  if (!meta || !content) return null
  return { meta, chapters: content.chapters, state, images }
}

export async function getState(id: string) {
  return (await dbp).get('state', id)
}

export async function putState(state: ReadingState) {
  await (await dbp).put('state', state)
  saved()
}

/** Puts a book where another device left it (lib/drive). */
export async function applyPlace(
  id: string,
  place: { title: string; originalTitle?: string; pct: number; openedAt: number; state: ReadingState; cover?: { cover: string; avatar: string } },
) {
  const tx = (await dbp).transaction(['books', 'state'], 'readwrite')
  const books = tx.objectStore('books')
  const meta = await books.get(id)
  if (meta) {
    const { originalTitle: _, customCover, preview, ...rest } = meta
    const { title, originalTitle, pct: progress, openedAt, state, cover } = place
    await books.put({
      ...rest,
      title,
      ...(originalTitle ? { originalTitle } : {}),
      progress,
      openedAt: openedAt || null,
      // the reader's own cover goes along; one from the book's file stays
      ...(cover ? { ...cover, customCover: true as const } : customCover ? { cover: null, avatar: null } : {}),
      // Home draws a new preview when the place has moved
      ...(preview?.seg === state.seg ? { preview } : {}),
    })
    await tx.objectStore('state').put(state)
  }
  await tx.done
  changed()
}

/** Saves the reading position and marks, and the progress (and Home preview) shown in the library. */
export async function saveState(state: ReadingState, progress: number, preview?: PostPreview | null) {
  const db = await dbp
  const tx = db.transaction(['books', 'state'], 'readwrite')
  const books = tx.objectStore('books')
  const meta = await books.get(state.id)
  await tx.objectStore('state').put(state)
  if (meta) {
    // null: the place moved without the reader (a sync link), so the old preview is wrong
    const { preview: old, ...rest } = meta
    const next = preview === undefined ? old : preview
    await books.put({ ...rest, progress, openedAt: Date.now(), ...(next ? { preview: next } : {}) })
  }
  await tx.done
  saved()
}

/** Moves the place in a book being listened to while its page isn't open, leaving its marks and notes as they are. */
export async function movePlace(id: string, seg: number, progress: number, preview: PostPreview) {
  const tx = (await dbp).transaction(['books', 'state'], 'readwrite')
  const books = tx.objectStore('books')
  const states = tx.objectStore('state')
  const [meta, state] = await Promise.all([books.get(id), states.get(id)])
  // deleted in the meantime: nothing to bring back
  if (meta) {
    await states.put({ ...(state ?? { id, likes: [], marks: [] }), seg })
    await books.put({ ...meta, progress, openedAt: Date.now(), preview })
  }
  await tx.done
  if (meta) changed()
}

/** Fills in a Home preview for a book read before previews were kept. Leaves the order of the library alone. */
export async function setPreview(id: string, preview: PostPreview) {
  const db = await dbp
  const meta = await db.get('books', id)
  if (meta) await db.put('books', { ...meta, preview })
}

/** Fills in the length of a book added before it was kept. Leaves the order of the library alone. */
export async function setChars(id: string, chars: number) {
  const tx = (await dbp).transaction('books', 'readwrite')
  const meta = await tx.store.get(id)
  if (meta) await tx.store.put({ ...meta, chars })
  await tx.done
}

export const MAX_TITLE = 500

/** Gives the book a title of the reader's own. Renaming it back to the file's title forgets the original. */
export async function renameBook(id: string, title: string) {
  const db = await dbp
  const meta = await db.get('books', id)
  const next = title.trim().slice(0, MAX_TITLE)
  if (!meta || !next) return
  const { originalTitle = meta.title, ...rest } = meta
  await db.put('books', next === originalTitle ? { ...rest, title: next } : { ...rest, title: next, originalTitle })
  changed()
}

/** Puts a picture of the reader's own on a book without a cover, or takes it off again. */
export async function setCover(id: string, pic: { cover: string; avatar: string } | null) {
  const tx = (await dbp).transaction('books', 'readwrite')
  const meta = await tx.store.get(id)
  if (meta && (!meta.cover || meta.customCover)) {
    const { customCover: _, ...rest } = meta
    await tx.store.put({ ...rest, ...(pic ? { ...pic, customCover: true as const } : { cover: null, avatar: null }) })
  }
  await tx.done
  changed()
}

export async function markOpened(id: string) {
  const db = await dbp
  const meta = await db.get('books', id)
  if (meta) await db.put('books', { ...meta, openedAt: Date.now() })
  changed()
}

/** The reader added a book that was already here: it counts as added now (lib/drive). */
export async function readdBook(id: string) {
  const tx = (await dbp).transaction('books', 'readwrite')
  const meta = await tx.store.get(id)
  if (meta) await tx.store.put({ ...meta, addedAt: Date.now() })
  await tx.done
  changed()
}

/* ---------- storage quota and persistence ---------- */

export interface StorageInfo {
  usage: number
  quota: number
  persisted: boolean
  supported: boolean
}

export async function storageInfo(): Promise<StorageInfo> {
  const s = navigator.storage
  if (!s?.estimate) return { usage: 0, quota: 0, persisted: false, supported: false }
  const [{ usage = 0, quota = 0 }, persisted] = await Promise.all([s.estimate(), s.persisted?.() ?? false])
  return { usage, quota, persisted, supported: true }
}

/** Asks the browser not to evict the library when the disk is low. Chrome grants this silently for installed or engaged sites; Firefox asks. */
export async function requestPersistence() {
  try {
    if (await navigator.storage?.persisted?.()) return true
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}
