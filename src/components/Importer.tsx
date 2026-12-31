import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { requestPersistence } from '@/lib/db'
import { ACCEPT, importFile, isBookName } from '@/lib/library'
import { takeShared } from '@/lib/shared'

interface LaunchParams {
  files: { getFile(): Promise<File> }[]
}
declare module 'react' {
  interface InputHTMLAttributes<T> {
    webkitdirectory?: string
  }
}
declare global {
  interface Window {
    launchQueue?: { setConsumer(fn: (p: LaunchParams) => void): void }
  }
}

const ImporterContext = createContext<{
  pick: () => void
  /** Adds every book in a folder. Missing where the browser can't choose one. */
  pickFolder?: () => void
}>({ pick: () => {} })
export const useImporter = () => useContext(ImporterContext)

const canPickFolder = 'webkitdirectory' in HTMLInputElement.prototype

/** The books among dropped files, looking inside folders. Call it during the drop itself; the list is gone after. */
function droppedBooks(items: DataTransferItemList): Promise<File[]> {
  const read = async (e: FileSystemEntry, inFolder: boolean): Promise<File[]> => {
    if (e.isFile) {
      // a file dropped by itself is tried whatever it is called, so the reader hears why it can't be opened
      if (inFolder && !isBookName(e.name)) return []
      return [await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no))]
    }
    const reader = (e as FileSystemDirectoryEntry).createReader()
    const out: File[] = []
    for (;;) {
      // comes a hundred at a time
      const some = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no))
      if (!some.length) return out
      for (const x of some) out.push(...(await read(x, true)))
    }
  }
  const entries = [...items].flatMap(i => i.webkitGetAsEntry() ?? [])
  return Promise.all(entries.map(e => read(e, false))).then(l => l.flat())
}

const books = (n: number) => `${n} ${n === 1 ? 'book' : 'books'}`

/** Adds many books under one message, with a summary at the end instead of a message each. */
async function addMany(files: File[]) {
  const t = toast.loading(`Adding ${books(files.length)}…`, { duration: Infinity })
  let [added, already, unkept] = [0, 0, 0]
  const failed: string[] = []
  for (const [i, file] of files.entries()) {
    toast.loading(`Adding ${i + 1} of ${files.length}`, { id: t, description: file.name })
    try {
      const r = await importFile(file)
      if (r.duplicate) already++
      else added++
      if (!r.original) unkept++
    } catch (e) {
      console.error(e)
      failed.push(file.name)
    }
  }
  const more = [
    already && `${already} already in your library`,
    failed.length && `Could not open ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? ` and ${failed.length - 3} more` : ''}`,
    unkept && `No room to keep ${unkept} of the original files, so they will not be backed up`,
  ].filter(Boolean)
  const show = failed.length ? toast.warning : toast.success
  show(added ? `Added ${books(added)}` : 'No new books added', {
    id: t,
    description: more.length ? `${more.join('. ')}.` : undefined,
    duration: failed.length ? 12_000 : 5000,
  })
}

/**
 * Owns every way a book gets in: the file picker, dropping files anywhere on the page, and once the
 * app is installed, the OS "Open with" menu (the manifest's file_handlers) and Android's share menu (share_target). One file opens
 * straight into the reader; several are added to the library.
 */
export function Importer({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  // one batch after another, however they come in
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const addAll = useCallback(
    async (files: File[]) => {
      if (files.length > 1) {
        await addMany(files)
        return void requestPersistence()
      }
      let opened: string | null = null
      for (const file of files) {
        const t = toast.loading(`Reading ${file.name}…`)
        try {
          const r = await importFile(file, (a, b) => toast.loading(`Reading ${file.name} (${a} of ${b})…`, { id: t }))
          toast.success(r.duplicate ? 'Already in your library' : `${r.title} is ready`, {
            id: t,
            description: !r.original
              ? 'There was no room to keep the original file, so it will not be backed up.'
              : r.duplicate
                ? file.name
                : undefined,
          })
          opened = r.id
        } catch (e) {
          console.error(e)
          toast.error(e instanceof Error ? e.message : 'Could not open that file.', { id: t, description: file.name })
        }
      }
      void requestPersistence()
      if (files.length === 1 && opened) navigate(`/read/${opened}`)
    },
    [navigate],
  )
  const run = useCallback(
    (files: File[]) => {
      if (!files.length) return
      return (queue.current = queue.current.then(() => addAll(files)).catch(console.error))
    },
    [addAll],
  )

  useEffect(() => {
    window.launchQueue?.setConsumer(async ({ files }) => {
      if (files?.length) void run(await Promise.all(files.map(f => f.getFile())))
    })
  }, [run])

  useEffect(() => {
    void takeShared()
      .then(({ files, problem }) => {
        if (problem) toast.error(problem)
        return run(files)
      })
      .catch(console.error)
  }, [run])

  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')
    let depth = 0
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth++
      setDragging(true)
    }
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault()
    }
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (!depth) setDragging(false)
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDragging(false)
      void droppedBooks(e.dataTransfer!.items)
        .then(files => {
          if (files.length) return run(files)
          toast('No books found there', { description: 'DoomReader opens EPUB, PDF, MOBI and TXT files.' })
        })
        .catch(e => {
          console.error(e)
          toast.error('Could not read what was dropped')
        })
    }
    addEventListener('dragenter', enter)
    addEventListener('dragover', over)
    addEventListener('dragleave', leave)
    addEventListener('drop', drop)
    return () => {
      removeEventListener('dragenter', enter)
      removeEventListener('dragover', over)
      removeEventListener('dragleave', leave)
      removeEventListener('drop', drop)
    }
  }, [run])

  const pick = useCallback(() => input.current?.click(), [])
  const folder = useRef<HTMLInputElement>(null)
  const pickFolder = useCallback(() => folder.current?.click(), [])

  return (
    <ImporterContext.Provider value={{ pick, pickFolder: canPickFolder ? pickFolder : undefined }}>
      {children}
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={e => {
          void run(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      <input
        ref={folder}
        type="file"
        webkitdirectory=""
        hidden
        onChange={e => {
          const files = Array.from(e.target.files ?? []).filter(f => isBookName(f.name))
          if (e.target.files?.length && !files.length)
            toast('No books found there', { description: 'DoomReader opens EPUB, PDF, MOBI and TXT files.' })
          void run(files)
          e.target.value = ''
        }}
      />
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-background/85 p-6">
          <div className="max-w-full rounded-3xl border-2 border-dashed border-primary px-8 py-12 text-center text-[22px] font-extrabold">
            Drop books or folders to add them
          </div>
        </div>
      )}
    </ImporterContext.Provider>
  )
}
