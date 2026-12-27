import { addBook, deleteBook, exportBook } from '@/lib/db'
import { forgetInDrive } from '@/lib/drive/cloud'
import { dropDelete, getOriginal, keepOriginal } from '@/lib/drive/records'
import type { BookImage } from '@/lib/types'

/**
 * Deletes a book, and returns the way back: everything it had here is held in memory while Undo is on offer. Its copy
 * in Drive isn't touched until that time is up (lib/drive/engine).
 */
export async function removeBook(id: string) {
  const [book, original] = await Promise.all([exportBook(id), getOriginal(id)])
  await forgetInDrive(id)
  await deleteBook(id)
  if (!book) return null
  return async () => {
    const images: Record<string, BookImage> = {}
    for (const { id: key, blob, w, h } of book.images) images[key.slice(id.length + 1)] = { blob, w, h }
    if (original) await keepOriginal(id, original.file, original.name)
    // added now, so that a deletion Drive has already heard about no longer applies to it
    await addBook({ ...book.meta, addedAt: Date.now() }, book.chapters, images, book.state)
    await dropDelete(id)
  }
}
