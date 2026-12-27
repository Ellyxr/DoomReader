import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'

import { onPrefsChange } from '@/hooks/prefs'
import { onBookSaved, onLibraryChange } from '@/lib/db'
import { onFinishedChange } from '@/lib/finished'
import { onShortcutsChange } from '@/lib/shortcuts'
import { onStreakChange } from '@/lib/streak'
import { account, download, DriveError, forgetAccess, getFile, SignInError, signOut } from './api'
import { syncAll } from './engine'
import { clearRecords, DELETE_AFTER, dropOriginal, getOriginal, getRecord, queueDelete } from './records'

/**
 * Backing up to Google Drive by itself: when the app opens, shortly after anything changes, when the app is put away,
 * and when the connection returns. Does nothing at all until the reader connects a Google account.
 */

const KEY = 'doomreader:drive'
const LAST_ACCOUNT = 'doomreader:drive-account'

interface Saved {
  account: string
  email: string
  lastSync: number
  noOriginal: number
}

export interface CloudStatus {
  connected: boolean
  email: string
  /**
   * `saved` is only ever shown when everything on this device was in Drive at `lastSync` and nothing changed since.
   */
  phase: 'saved' | 'waiting' | 'syncing' | 'offline' | 'signin' | 'error'
  /** What is being done, or what went wrong. */
  detail: string
  lastSync: number
  /** Books whose EPUB or PDF was not kept, because they were added before the app did that. */
  noOriginal: number
}

function load(): Saved | null {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || 'null')
    return o && typeof o === 'object' ? { account: '', email: '', lastSync: 0, noOriginal: 0, ...o } : null
  } catch {
    return null
  }
}

let saved = load()
let status: CloudStatus = {
  connected: !!saved,
  email: saved?.email ?? '',
  phase: 'waiting',
  detail: '',
  lastSync: saved?.lastSync ?? 0,
  noOriginal: saved?.noOriginal ?? 0,
}
const listeners = new Set<() => void>()

function show(next: Partial<CloudStatus>) {
  status = { ...status, ...next }
  listeners.forEach(l => l())
}
function store(next: Saved | null) {
  saved = next
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  } catch {
    /* private mode: connected for this session */
  }
  show({ connected: !!next, email: next?.email ?? '', lastSync: next?.lastSync ?? 0, noOriginal: next?.noOriginal ?? 0 })
}

export const useCloud = () =>
  useSyncExternalStore(
    l => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    () => status,
  )

/* ---------- when to back up ---------- */

const AFTER_READING = 15_000
const AFTER_CHANGE = 1500
const RETRY = { first: 30_000, max: 10 * 60_000 }
/** Coming back to the app looks for changes from other devices, at most this often. */
const LOOK_AGAIN = 60_000

let timer = 0
let due = Infinity
let running = false
/** Counts changes, so a pass can tell whether something changed while it ran. */
let changes = 0
let failures = 0

/** Runs a pass in `wait` ms, or sooner if one is already due sooner. */
function schedule(wait: number) {
  if (!saved || status.phase === 'signin') return
  const at = Date.now() + wait
  if (at >= due) return
  clearTimeout(timer)
  due = at
  timer = window.setTimeout(() => void run(), wait)
}

function changed(wait: number) {
  changes++
  if (!saved) return
  if (status.phase === 'saved') show({ phase: 'waiting', detail: '' })
  schedule(wait)
}

async function run() {
  clearTimeout(timer)
  due = Infinity
  if (!saved || running) return
  if (!navigator.onLine) return show({ phase: 'offline', detail: '' })
  running = true
  const before = changes
  const me = saved
  let next = 0
  show({ phase: 'syncing', detail: '' })
  try {
    const pass = async () => {
      if (!me.account) await identify()
      return syncAll(detail => show({ detail }))
    }
    // one tab at a time; the others look again later
    const result = navigator.locks
      ? await navigator.locks.request('doomreader:drive', { ifAvailable: true }, lock => (lock ? pass() : null))
      : await pass()
    if (!saved) return // disconnected meanwhile
    failures = 0
    if (!result) {
      show({ phase: 'waiting', detail: '' })
      next = RETRY.first
    } else {
      store({ ...saved, lastSync: Date.now(), noOriginal: result.noOriginal })
      if (result.restored)
        toast.success(`Restored ${result.restored} ${result.restored === 1 ? 'book' : 'books'} from Google Drive`)
      if (result.deferred) next = LOOK_AGAIN
      if (result.undoable) next = DELETE_AFTER
      show({ phase: changes === before && !result.undoable ? 'saved' : 'waiting', detail: '' })
      if (changes !== before) next = AFTER_CHANGE
    }
  } catch (e) {
    if (!saved) return
    if (e instanceof SignInError) {
      show({ phase: 'signin', detail: e.message })
      toast.error('Google Drive backup has stopped', {
        description: e.message,
        duration: Infinity,
        action: { label: 'Sign in', onClick: connect },
      })
      return
    }
    console.error(e)
    if (!navigator.onLine) show({ phase: 'offline', detail: '' })
    else {
      // fetch throws a TypeError when it can't connect; its message means nothing to a reader
      const known = e instanceof DriveError || (e instanceof Error && !(e instanceof TypeError) && !(e instanceof DOMException))
      show({ phase: 'error', detail: known ? (e as Error).message : 'Could not reach Google Drive. It will try again.' })
      next = Math.min(RETRY.max, RETRY.first * 2 ** failures++)
    }
  } finally {
    running = false
    if (next) schedule(next)
  }
}

/** Learns which account this is. What was remembered about another account's Drive says nothing about this one. */
async function identify() {
  const { id, email } = await account()
  if (!saved) return
  if (localStorage.getItem(LAST_ACCOUNT) !== id) await clearRecords()
  localStorage.setItem(LAST_ACCOUNT, id)
  store({ ...saved, account: id, email })
}

/* ---------- for the interface ---------- */

export const connect = () => location.assign('/api/auth/login')

export function backUpNow() {
  failures = 0
  void run()
}

/** Stops backing up from this browser. What is in Drive stays there. */
export async function disconnect() {
  clearTimeout(timer)
  due = Infinity
  store(null)
  forgetAccess()
  localStorage.removeItem(LAST_ACCOUNT)
  await clearRecords()
  await signOut()
}

/** Call before deleting a book here, so that its copy in Drive goes too instead of coming back. */
export async function forgetInDrive(id: string) {
  if (saved) await queueDelete(id)
  await dropOriginal(id)
}

/** The EPUB or PDF a book came from, from this device or Drive. Null if it was never kept. */
export async function originalOf(id: string): Promise<{ name: string; file: Blob } | null> {
  const here = await getOriginal(id)
  if (here) return here
  const file = saved && (await getRecord(id))?.originalFile
  const info = file ? await getFile(file) : null
  return info && { name: info.name, file: await download(info.id) }
}

const RESULT: Record<string, string> = {
  denied: 'DoomReader was not given access to Google Drive.',
  failed: 'Google sign-in did not work. Try again.',
  setup: 'Google sign-in is not set up on this server.',
}

let started = false
/** Called once at startup. Also picks up the result of signing in, which arrives as ?drive=… in the address. */
export function startCloud() {
  if (started) return
  started = true
  const url = new URL(location.href)
  const result = url.searchParams.get('drive')
  if (result) {
    url.searchParams.delete('drive')
    history.replaceState(history.state, '', url)
    if (result === 'connected') {
      store({ account: '', email: '', lastSync: saved?.lastSync ?? 0, noOriginal: 0 })
      toast.success('Connected to Google Drive')
    } else if (RESULT[result]) toast.error(RESULT[result])
  }

  onLibraryChange(() => changed(AFTER_CHANGE))
  onBookSaved(() => changed(AFTER_READING))
  onStreakChange(() => changed(AFTER_READING))
  onPrefsChange(() => changed(AFTER_CHANGE))
  onShortcutsChange(() => changed(AFTER_CHANGE))
  onFinishedChange(() => changed(AFTER_CHANGE))
  addEventListener('online', () => schedule(0))
  addEventListener('offline', () => saved && !running && show({ phase: 'offline', detail: '' }))
  document.addEventListener('visibilitychange', () => {
    // put away: send what is waiting now, while the page is still allowed to run
    if (document.visibilityState === 'hidden') {
      if (due < Infinity) schedule(0)
    } else if (Date.now() - status.lastSync > LOOK_AGAIN) schedule(0)
  })
  schedule(0)
}
