/** The few Google Drive calls the backup needs. The page talks to Drive directly; only access tokens come from /api. */

const FILES = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'
const FIELDS = 'id,name,md5Checksum,size,trashed,createdTime,appProperties'

/** Signing in again is the only way on. */
export class SignInError extends Error {}
/** Anything else that stopped the backup, in words for the reader. */
export class DriveError extends Error {}

export interface DriveFile {
  id: string
  name: string
  md5Checksum?: string
  /** In bytes; Drive sends it as text. */
  size?: string
  trashed?: boolean
  /** Private to this app: what the file is, and for which book. `deleted` is when the book was deleted. */
  appProperties?: { app?: string; kind?: string; book?: string; deleted?: string }
}

interface Metadata {
  name?: string
  mimeType?: string
  parents?: string[]
  trashed?: boolean
  appProperties?: Record<string, string | null>
}

/* ---------- access ---------- */

let access: { token: string; until: number } | null = null
export const forgetAccess = () => void (access = null)

const auth = (action: string) => fetch(`/api/auth/${action}`, { method: 'POST', headers: { 'X-DoomReader': '1' } })

async function token() {
  if (access && access.until > Date.now()) return access.token
  const r = await auth('token')
  if (r.status === 401) throw new SignInError('Sign in to Google again to keep backing up.')
  const data = r.ok ? await r.json().catch(() => null) : null
  if (!data?.token) throw new DriveError('Could not connect to Google. It will try again.')
  access = { token: data.token, until: Date.now() + (data.expiresIn - 120) * 1000 }
  return data.token as string
}

export async function signOut() {
  forgetAccess()
  await auth('logout')
}

/* ---------- requests ---------- */

async function send(url: string, init: RequestInit = {}, missingOk = false): Promise<Response> {
  for (let retry = false; ; retry = true) {
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${await token()}`)
    const r = await fetch(url, { ...init, headers })
    if (r.ok || (missingOk && r.status === 404)) return r
    if (r.status === 401 && !retry) {
      forgetAccess()
      continue
    }
    if (r.status === 401) throw new SignInError('Sign in to Google again to keep backing up.')
    const body = await r.json().catch(() => null)
    const reason: string = body?.error?.errors?.[0]?.reason ?? ''
    console.error('Drive', r.status, reason, body?.error?.message)
    if (reason === 'storageQuotaExceeded') throw new DriveError('Your Google Drive is full.')
    if (reason === 'accessNotConfigured') throw new DriveError('The Google Drive API is not turned on for this app.')
    if (reason === 'insufficientPermissions') throw new SignInError('Sign in again and allow access to Google Drive.')
    throw new DriveError('Google Drive had a problem. It will try again.')
  }
}

const jsonBody = (data: unknown) => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
})

/** The signed-in account. */
export async function account(): Promise<{ id: string; email: string }> {
  const r = await send('https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)')
  const { user } = await r.json()
  return { id: user?.permissionId ?? '', email: user?.emailAddress ?? '' }
}

/** Every file this app keeps in Drive, oldest first, leaving out anything in the trash. */
export async function listFiles() {
  const files: DriveFile[] = []
  let page = ''
  do {
    const q = new URLSearchParams({
      q: "trashed = false and appProperties has { key='app' and value='doomreader' }",
      fields: `nextPageToken,files(${FIELDS})`,
      orderBy: 'createdTime',
      pageSize: '1000',
      ...(page ? { pageToken: page } : {}),
    })
    const r = await (await send(`${FILES}?${q}`)).json()
    files.push(...(r.files ?? []))
    page = r.nextPageToken ?? ''
  } while (page)
  return files
}

/** One file by id, or null if it is gone or in the trash. */
export async function getFile(id: string): Promise<DriveFile | null> {
  const r = await send(`${FILES}/${encodeURIComponent(id)}?fields=${FIELDS}`, {}, true)
  if (!r.ok) return null
  const f: DriveFile = await r.json()
  return f.trashed ? null : f
}

export async function download(id: string) {
  return (await send(`${FILES}/${encodeURIComponent(id)}?alt=media`)).blob()
}

export async function createFolder(name: string, appProperties: Record<string, string>): Promise<DriveFile> {
  const meta: Metadata = { name, mimeType: 'application/vnd.google-apps.folder', appProperties }
  return (await send(`${FILES}?fields=${FIELDS}`, { method: 'POST', ...jsonBody(meta) })).json()
}

export async function patchFile(id: string, meta: Metadata): Promise<DriveFile> {
  return (await send(`${FILES}/${encodeURIComponent(id)}?fields=${FIELDS}`, { method: 'PATCH', ...jsonBody(meta) })).json()
}

/** Creates a file, or with `id` replaces that file's content. Drive shows it only once all of it has arrived. */
export async function putFile(content: Blob, meta: Metadata, id?: string): Promise<DriveFile> {
  const start = await send(
    `${UPLOAD}${id ? '/' + encodeURIComponent(id) : ''}?uploadType=resumable&fields=${FIELDS}`,
    { method: id ? 'PATCH' : 'POST', ...jsonBody(meta) },
  )
  const to = start.headers.get('Location')
  if (!to) throw new DriveError('Google Drive had a problem. It will try again.')
  return (await send(to, { method: 'PUT', body: content })).json()
}
