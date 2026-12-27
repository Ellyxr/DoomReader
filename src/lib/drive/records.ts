import { openDB, type DBSchema } from 'idb'

import type { Place } from './place'
import type { Settings } from './settings'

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

/** How long Undo is offered after deleting a book, and how long Drive waits before following: a little longer. */
export const UNDO_MS = 8000
export const DELETE_AFTER = UNDO_MS + 2500

export const queueDelete = async (id: string) => void (await (await dbp).put('deletes', { id, at: Date.now() }))
export const listDeletes = async () => (await dbp).getAll('deletes')
export const isDeleted = async (id: string) => (await (await dbp).getKey('deletes', id)) !== undefined
export const dropDelete = async (id: string) => (await dbp).delete('deletes', id)

export const keepOriginal = async (id: string, file: Blob, name: string) =>
  void (await (await dbp).put('originals', { id, name, file }))
export const getOriginal = async (id: string) => (await dbp).get('originals', id)
export const dropOriginal = async (id: string) => (await dbp).delete('originals', id)

/**
 * The settings file in Drive, and what was in it when this device last agreed. In localStorage because it is small, and
 * because a new version of this database would have to wait for older tabs to close.
 */
const SETTINGS = 'doomreader:drive-settings'
export interface SettingsRecord {
  file: string
  md5?: string
  base: Settings
}
export function getSettingsRecord(): SettingsRecord | null {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS) || 'null')
  } catch {
    return null
  }
}
export const putSettingsRecord = (r: SettingsRecord) => localStorage.setItem(SETTINGS, JSON.stringify(r))

/** Forgets what is in Drive. Originals still waiting to be sent stay. */
export async function clearRecords() {
  localStorage.removeItem(SETTINGS)
  const db = await dbp
  await Promise.all([db.clear('books'), db.clear('deletes')])
}
