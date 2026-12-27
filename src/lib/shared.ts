/** Must match public/share-sw.js, which puts the files there. */
const SHARED = 'doomreader-shared'

const PROBLEM: Record<string, string> = {
  none: 'There was no EPUB or PDF in what was shared.',
  failed: 'Could not read the shared file. Try sharing it again, or add it with the + button.',
}

/** Books shared from another app since last time, and what went wrong if one didn't make it. */
export async function takeShared(): Promise<{ files: File[]; problem?: string }> {
  const url = new URL(location.href)
  const result = url.searchParams.get('shared')
  if (result) {
    url.searchParams.delete('shared')
    history.replaceState(history.state, '', url)
  }
  const files: File[] = []
  if ('caches' in window && (await caches.has(SHARED))) {
    const cache = await caches.open(SHARED)
    for (const key of await cache.keys()) {
      const r = await cache.match(key)
      // let go of it first: whoever deletes it adds it, and a file that breaks the app can't do so at every start
      if (!r || !(await cache.delete(key))) continue
      const blob = await r.blob()
      files.push(new File([blob], decodeURIComponent(r.headers.get('X-File-Name') ?? 'Shared book'), { type: blob.type }))
    }
  }
  return { files, problem: result && !files.length ? PROBLEM[result] : undefined }
}
