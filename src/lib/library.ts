import { addBook, hasBook, readdBook } from '@/lib/db'
import { dropOriginal, keepOriginal } from '@/lib/drive/records'
import { bookChars } from '@/lib/feed'
import { isMobi } from '@/lib/parse/palm'
import { SAMPLE_ID, sampleBook } from '@/lib/sample'
import type { BookFormat, BookMeta, ParsedBook } from '@/lib/types'

export const ACCEPT =
  '.epub,.pdf,.mobi,.azw,.azw3,.txt,application/epub+zip,application/pdf,application/x-mobipocket-ebook,text/plain' +
  // Android goes by type, and has none for .mobi
  (/Android/.test(navigator.userAgent) ? ',application/octet-stream' : '')
/** What to take from a folder, by name. */
export const isBookName = (name: string) => /\.(epub|pdf|mobi|azw3?|txt)$/i.test(name)

/** Bigger files are refused before parsing; a book this size would only freeze the tab. */
export const MAX_BOOK_BYTES = 300 * 1024 * 1024

async function sniff(file: File): Promise<BookFormat | null> {
  const head = new Uint8Array(await file.slice(0, 68).arrayBuffer())
  const magic = String.fromCharCode(...head.subarray(0, 5))
  if (magic.startsWith('%PDF')) return 'pdf'
  if (magic.startsWith('PK')) return /\.pdf$/i.test(file.name) ? null : 'epub'
  if (isMobi(head)) return 'mobi'
  if (/\.txt$/i.test(file.name) || (file.type === 'text/plain' && !/\.\w{2,4}$/.test(file.name))) return 'txt'
  return null
}

/** Content hash, so adding the same file twice opens the existing copy instead of duplicating it. */
async function fileId(file: File) {
  try {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
    return Array.from(new Uint8Array(digest).slice(0, 12), b => b.toString(16).padStart(2, '0')).join('')
  } catch {
    // crypto.subtle is missing outside secure contexts (e.g. plain http on a LAN IP)
    return `${file.name}-${file.size}-${file.lastModified}`.replace(/[^\w-]/g, '_')
  }
}

function toMeta(id: string, book: ParsedBook, format: BookFormat, file?: File): BookMeta {
  return {
    id,
    title: book.title,
    author: book.author,
    format,
    cover: book.cover,
    avatar: book.avatar,
    fileName: file?.name ?? '',
    fileSize: file?.size ?? 0,
    chapterCount: book.chapters.length,
    chars: bookChars(book.chapters),
    addedAt: Date.now(),
    openedAt: null,
    progress: 0,
  }
}

export interface ImportResult {
  id: string
  title: string
  duplicate: boolean
  /** The file itself was kept too, for the Google Drive backup. */
  original: boolean
}

/** Running out of room for the file is no reason not to read the book. */
const keepFile = (id: string, file: File) =>
  keepOriginal(id, file, file.name).then(
    () => true,
    e => {
      console.error(e)
      return false
    },
  )

export async function importFile(file: File, onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
  if (file.size > MAX_BOOK_BYTES) throw new Error(`${file.name} is over ${MAX_BOOK_BYTES >> 20} MB, too big to open.`)
  const format = await sniff(file)
  if (!format) throw new Error(`${file.name} is not an EPUB, PDF, MOBI or TXT.`)
  const id = await fileId(file)
  if (await hasBook(id)) {
    // the way to save the file of a book added before files were kept
    const original = await keepFile(id, file)
    await readdBook(id)
    return { id, title: file.name, duplicate: true, original }
  }

  // parsers are loaded on demand so pdf.js and JSZip stay out of the first load
  const book =
    format === 'pdf'
      ? await (await import('@/lib/parse/pdf')).parsePdf(file, onProgress)
      : format === 'mobi'
        ? await (await import('@/lib/parse/mobi')).parseMobi(file, onProgress)
        : format === 'txt'
          ? await (await import('@/lib/parse/txt')).parseTxt(file)
          : await (await import('@/lib/parse/epub')).parseEpub(file, onProgress)

  // before the book, so a backup that starts as soon as the book appears finds the file
  const original = await keepFile(id, file)
  try {
    await addBook(toMeta(id, book, format, file), book.chapters, book.images)
  } catch (e) {
    await dropOriginal(id).catch(() => {})
    throw e
  }
  return { id, title: book.title, duplicate: false, original }
}

const SEEDED = 'doomreader:seeded'

/** Puts the sample book in the library on first run. Deleting it later is respected. */
export async function seedSample() {
  try {
    if (localStorage.getItem(SEEDED)) return
    localStorage.setItem(SEEDED, '1')
  } catch {
    return
  }
  if (await hasBook(SAMPLE_ID)) return
  const book = sampleBook()
  await addBook(toMeta(SAMPLE_ID, book, 'sample'), book.chapters)
}
