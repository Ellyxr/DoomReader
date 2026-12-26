import { openDB, type DBSchema } from 'idb'

import type { Place } from './place'

/**
 * What this device remembers about the copy in Drive. It is only ever a hint: Drive's own list of files decides what
 * is backed up, and a book that is missing here is never taken to mean it should be deleted there. That takes an
 * entry in `deletes`, written when the reader deletes a book. A database of its own, so the library's stays as it was.
 */
interface Schema extends DBSchema {
  books: { key: string; value: BookRecord }
  deletes: { key: string; value: { id: string; at: number } }
  /** The EPUB or PDF each book came from, kept until it is in Drive (for good if Drive is never connected). */
  originals: { key: string; value: { id: string; name: string; file: Blob } }
}

export interface BookRecord {
  id: string
  bookFile: string
  placeFile?: string
  originalFile?: string
  /** The place file's checksum, and what was in it, when this device and Drive last agreed. */
  md5?: string
  base?: Place
}

const dbp = openDB<Schema>('doomreader-drive', 1, {
  upgrade(db) {
    db.createObjectStore('books', { keyPath: 'id' })
    db.createObjectStore('deletes', { keyPath: 'id' })
    db.createObjectStore('originals', { keyPath: 'id' })
  },
})

export const getRecord = async (id: string) => (await dbp).get('books', id)
export const putRecord = async (r: BookRecord) => void (await (await dbp).put('books', r))
export const dropRecord = async (id: string) => (await dbp).delete('books', id)

export const queueDelete = async (id: string) => void (await (await dbp).put('deletes', { id, at: Date.now() }))
export const listDeletes = async () => (await dbp).getAll('deletes')
export const isDeleted = async (id: string) => (await (await dbp).getKey('deletes', id)) !== undefined
export const dropDelete = async (id: string) => (await dbp).delete('deletes', id)

export const keepOriginal = async (id: string, file: File) =>
  void (await (await dbp).put('originals', { id, name: file.name, file }))
export const getOriginal = async (id: string) => (await dbp).get('originals', id)
export const dropOriginal = async (id: string) => (await dbp).delete('originals', id)

/** Forgets what is in Drive. Originals still waiting to be sent stay. */
export async function clearRecords() {
  const db = await dbp
  await Promise.all([db.clear('books'), db.clear('deletes')])
}
