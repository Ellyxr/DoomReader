import { applyPlace, getMeta, getState, listBooks } from '@/lib/db'
import type { BookMeta } from '@/lib/types'
import { createFolder, download, DriveError, getFile, listFiles, patchFile, putFile, type DriveFile } from './api'
import { mergePlace, packPlace, placeOf, samePlace, unpackPlace, type Place } from './place'
import { bookLock } from './lock'
import {
  DELETE_AFTER,
  dropDelete,
  dropOriginal,
  dropRecord,
  getOriginal,
  getRecord,
  getSettingsRecord,
  isDeleted,
  listDeletes,
  putRecord,
  putSettingsRecord,
  type BookRecord,
} from './records'
import {
  applySettings,
  localSettings,
  mergeSettings,
  packSettings,
  sameSettings,
  unpackSettings,
  type Settings,
} from './settings'

/**
 * One pass of keeping the library and Drive the same. In a "DoomReader" folder, each book has up to three files: the
 * EPUB or PDF it came from; a zip with its text and pictures, in the same format as a downloaded backup; and a small
 * JSON file with its place. The first two are sent once. One more file holds the settings, streak and shortcuts.
 *
 * Nothing in Drive is removed because it is missing here. Only a book the reader deleted goes, and it goes to Drive's
 * trash; its place file stays behind, marked, so other devices know not to send the book again.
 */

export type Report = (text: string) => void

const props = (kind: string, book?: string) => ({ app: 'doomreader', kind, ...(book ? { book } : {}) })

const fileName = (title: string) =>
  title
    .replace(/[\p{Cc}\\/:*?"<>|]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'Book'

/**
 * Runs `fn` unless the book is open in a reader (here or in another tab), which would write its own idea of the place
 * over whatever `fn` saved. Readers hold the same lock, shared (pages/Reader), and wait for `fn` before they load.
 */
async function whileClosed(id: string, fn: () => Promise<void>): Promise<boolean> {
  if (!navigator.locks) return fn().then(() => true)
  return navigator.locks.request(bookLock(id), { ifAvailable: true }, async lock => {
    if (!lock) return false
    await fn()
    return true
  })
}

async function localPlace(id: string) {
  const meta = await getMeta(id)
  return meta ? placeOf(meta, await getState(id)) : null
}

interface Remote {
  folder: DriveFile | null
  books: Map<string, DriveFile>
  places: Map<string, DriveFile>
  originals: Map<string, DriveFile>
  settings: DriveFile | null
}

async function readRemote(): Promise<Remote> {
  const r: Remote = { folder: null, books: new Map(), places: new Map(), originals: new Map(), settings: null }
  for (const f of await listFiles()) {
    const { kind, book } = f.appProperties ?? {}
    // oldest first, and the oldest wins, so devices that made the same file at once settle on one
    if (kind === 'folder') r.folder ??= f
    else if (kind === 'settings') r.settings ??= f
    else if (book && kind === 'book' && !r.books.has(book)) r.books.set(book, f)
    else if (book && kind === 'place' && !r.places.has(book)) r.places.set(book, f)
    else if (book && kind === 'original' && !r.originals.has(book)) r.originals.set(book, f)
  }
  return r
}

/**
 * `deferred` counts books whose newer place in Drive has to wait until they are closed here; `noOriginal`, books added
 * before originals were kept, whose file is neither here nor in Drive; `undoable`, that a book deleted just now is
 * still in Drive in case the reader takes it back.
 */
export async function syncAll(
  report: Report,
): Promise<{ restored: number; deferred: number; noOriginal: number; undoable: boolean }> {
  const remote = await readRemote()

  let undoable = false
  for (const { id, at } of await listDeletes()) {
    const meta = await getMeta(id)
    if (meta) {
      // added again since; or else it is just being deleted, and the next pass will see it gone
      if (meta.addedAt > at) await dropDelete(id)
      continue
    }
    if (Math.abs(Date.now() - at) < DELETE_AFTER) {
      undoable = true
      remote.books.delete(id) // not to be restored meanwhile
      continue
    }
    const rec = await getRecord(id)
    const place = remote.places.get(id) ?? (rec?.placeFile ? await getFile(rec.placeFile) : null)
    const book = remote.books.get(id) ?? (rec?.bookFile ? await getFile(rec.bookFile) : null)
    if (place) remote.places.set(id, await patchFile(place.id, { appProperties: { deleted: String(at) } }))
    const original = remote.originals.get(id) ?? (rec?.originalFile ? await getFile(rec.originalFile) : null)
    if (book) await patchFile(book.id, { trashed: true })
    if (original) await patchFile(original.id, { trashed: true })
    remote.books.delete(id)
    remote.originals.delete(id)
    await dropRecord(id)
    await dropDelete(id)
  }

  const deletedAt = (id: string) => Number(remote.places.get(id)?.appProperties?.deleted ?? 0)
  // a book deleted on another device stays on this one, and is only sent again if it is read or added after that
  const wanted = (b: BookMeta) =>
    b.format !== 'sample' && Math.max(b.addedAt, b.openedAt ?? 0) > deletedAt(b.id)

  const local = await listBooks()
  const have = new Set(local.map(b => b.id))
  const mine = local.filter(wanted)
  const missing = [...remote.books.keys()].filter(id => !have.has(id) && !deletedAt(id))

  let folder: string | undefined
  const folderId = async () => (folder ??= (remote.folder ?? (await createFolder('DoomReader', props('folder')))).id)

  await syncSettings(remote.settings, folderId)

  let restored = 0
  // one damaged file must not keep the other books from being restored or sent, but it is reported at the end
  let damaged: RestoreError | null = null
  for (const [n, id] of missing.entries()) {
    report(`Restoring ${n + 1} of ${missing.length}`)
    try {
      if (await restoreBook(id, remote)) restored++
    } catch (e) {
      if (!(e instanceof RestoreError)) throw e
      damaged = e
    }
  }

  let deferred = 0
  let noOriginal = 0
  for (const [n, b] of mine.entries()) {
    const rec: BookRecord = (await getRecord(b.id)) ?? { id: b.id, bookFile: '' }
    let file = remote.books.get(b.id)
    // a file sent moments ago can be missing from the list, so ask for it by name before sending it again
    if (!file && rec.bookFile) file = (await getFile(rec.bookFile)) ?? undefined
    if (!file) {
      report(`Backing up ${n + 1} of ${mine.length}`)
      const { createBackup } = await import('@/lib/backup')
      const { blob, count } = await createBackup(undefined, b.id)
      if (!count) continue // deleted a moment ago
      file = await putFile(blob, {
        name: `${fileName(b.title)}.doomreader.zip`,
        mimeType: 'application/zip',
        parents: [await folderId()],
        appProperties: props('book', b.id),
      })
    }
    if (rec.bookFile !== file.id) {
      rec.bookFile = file.id
      await putRecord(rec)
    }
    if (!(await sendOriginal(b, rec, remote.originals.get(b.id), folderId, () => report(`Saving the file of ${b.title}`))))
      noOriginal++
    if (!(await syncPlace(b, rec, remote.places.get(b.id), folderId))) deferred++
  }
  if (damaged) throw damaged
  return { restored, deferred, noOriginal, undoable }
}

const MIME: Partial<Record<BookMeta['format'], string>> = {
  epub: 'application/epub+zip',
  pdf: 'application/pdf',
  mobi: 'application/x-mobipocket-ebook',
  txt: 'text/plain',
}

async function syncSettings(listed: DriveFile | null, folderId: () => Promise<string>) {
  const rec = getSettingsRecord()
  const file = listed ?? (rec ? await getFile(rec.file) : null)
  const upload = async (s: Settings) =>
    putFile(
      packSettings(s),
      file
        ? { name: file.name }
        : {
            name: 'Settings.json',
            mimeType: 'application/json',
            parents: [await folderId()],
            appProperties: props('settings'),
          },
      file?.id,
    )
  if (!file) {
    const mine = localSettings()
    const sent = await upload(mine)
    return putSettingsRecord({ file: sent.id, md5: sent.md5Checksum, base: mine })
  }
  const base = rec?.file === file.id ? rec.base : null
  if (base && rec?.md5 === file.md5Checksum && sameSettings(localSettings(), base)) return

  const there = unpackSettings(await (await download(file.id)).text())
  const here = localSettings()
  const merged = there ? mergeSettings(here, there, base) : { mine: here, file: here }
  applySettings(merged.mine)
  const after = there && sameSettings(merged.file, there) ? file : await upload(merged.file)
  putSettingsRecord({ file: file.id, md5: after.md5Checksum, base: merged.mine })
}

/** Sends the book's own file if it is still waiting here. Returns whether Drive has it. */
async function sendOriginal(
  b: BookMeta,
  rec: BookRecord,
  listed: DriveFile | undefined,
  folderId: () => Promise<string>,
  onSend: () => void,
) {
  const here = await getOriginal(b.id)
  let file = listed ?? (rec.originalFile ? await getFile(rec.originalFile) : null)
  if (here && Number(file?.size) !== here.file.size) {
    onSend()
    const meta = { name: here.name, appProperties: props('original', b.id) }
    file = file
      ? await putFile(here.file, meta, file.id)
      : await putFile(here.file, {
          ...meta,
          mimeType: MIME[b.format] ?? 'application/octet-stream',
          parents: [await folderId()],
        })
    if (Number(file.size) !== here.file.size) throw new DriveError(`${here.name} did not arrive whole. It will try again.`)
  }
  if (rec.originalFile !== file?.id) {
    rec.originalFile = file?.id
    await putRecord(rec)
  }
  // only now that Drive has all of it is the copy here let go
  if (here) await dropOriginal(b.id)
  return !!file
}

async function restoreBook(id: string, remote: Remote) {
  const file = remote.books.get(id)!
  const blob = await download(file.id)
  // it may have been deleted or added here while that was under way
  if ((await isDeleted(id)) || (await getMeta(id))) return false
  const { restoreBackup } = await import('@/lib/backup')
  try {
    await restoreBackup(new File([blob], file.name), undefined, id)
  } catch (e) {
    console.error('Could not restore', file.name, e)
  }
  if (!(await getMeta(id))) throw new RestoreError(file.name)
  const pf = remote.places.get(id)
  const there = pf && unpackPlace(id, await (await download(pf.id)).text())
  // the zip has the place from when the book was sent; the place file is newer
  if (pf && there && (await whileClosed(id, () => applyPlace(id, there))))
    await putRecord({ id, bookFile: file.id, placeFile: pf.id, md5: pf.md5Checksum, base: there })
  return true
}

class RestoreError extends DriveError {
  constructor(name: string) {
    super(`${name} in your Drive could not be read.`)
  }
}

/** Returns false when Drive has something newer that can't be put in place while the book is open. */
async function syncPlace(b: BookMeta, rec: BookRecord, listed: DriveFile | undefined, folderId: () => Promise<string>) {
  const here = await localPlace(b.id)
  if (!here) return true
  const file = listed ?? (rec.placeFile ? await getFile(rec.placeFile) : null)
  const upload = async (p: Place) => {
    if (file) {
      // another device may have written since the list was read; look again and leave it for the next pass if so
      const now = await getFile(file.id)
      if (now?.md5Checksum !== file.md5Checksum) throw new DriveError('Another device is backing up. It will try again.')
    }
    return putFile(
      packPlace(b.id, p),
      {
        name: `${fileName(p.title)}.place.json`,
        ...(file ? {} : { mimeType: 'application/json', parents: [await folderId()] }),
        appProperties: { ...props('place', b.id), ...(file?.appProperties?.deleted ? { deleted: null } : {}) } as Record<
          string,
          string | null
        >,
      },
      file?.id,
    )
  }
  const agree = (f: DriveFile, base: Place) => putRecord({ ...rec, placeFile: f.id, md5: f.md5Checksum, base })

  // nothing there yet, or left from before the book was deleted: this device's place is the only one
  if (!file || file.appProperties?.deleted) {
    await agree(await upload(here), here)
    return true
  }
  const base = rec.placeFile === file.id ? (rec.base ?? null) : null
  if (base && rec.md5 === file.md5Checksum) {
    if (!samePlace(here, base)) await agree(await upload(here), here)
    return true
  }

  const there = unpackPlace(b.id, await (await download(file.id)).text())
  let merged = there ? mergePlace(here, there, base) : here
  let applied = samePlace(merged, here)
  if (!applied)
    applied = await whileClosed(b.id, async () => {
      // the place may have moved while Drive was answering
      const now = await localPlace(b.id)
      if (!now) return
      merged = mergePlace(now, there!, base)
      await applyPlace(b.id, merged)
    })
  const after = there && samePlace(merged, there) ? file : await upload(merged)
  // not applied: leave the record alone, so the next pass still sees Drive's changes as new
  if (applied) await agree(after, merged)
  return applied
}
