/** The lock that says a book is open in a reader, in any tab. */
export const bookLock = (id: string) => `doomreader:book:${id}`

/** Marks a book as open until `release`. Wait for `held` before reading its place: Drive may be saving a newer one. */
export function holdBook(id: string) {
  let release = () => {}
  const until = new Promise<void>(r => (release = r))
  const held = new Promise<void>(resolve => {
    if (!navigator.locks) return resolve()
    navigator.locks
      .request(bookLock(id), { mode: 'shared' }, () => {
        resolve()
        return until
      })
      .catch(() => resolve())
  })
  return { held, release }
}
