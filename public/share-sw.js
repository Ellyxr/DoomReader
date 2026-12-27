// Books shared to DoomReader from another app (the manifest's share_target, on Android). Loaded into the generated
// service worker with importScripts (vite.config.ts). A share arrives as a form post, which only the service worker
// can read: it sets the files aside in Cache Storage and opens the app, which adds them (src/lib/shared.ts).
/* global self, caches */

const SHARED = 'doomreader-shared'

async function takeShare(request) {
  const home = new URL('./', self.registration.scope)
  try {
    const files = (await request.formData()).getAll('books').filter(f => f instanceof File && f.size)
    const cache = await caches.open(SHARED)
    for (const [i, f] of files.entries()) {
      const key = new URL(`./shared/${Date.now()}-${i}`, home)
      await cache.put(key, new Response(f, { headers: { 'X-File-Name': encodeURIComponent(f.name) } }))
    }
    home.search = files.length ? '?shared=1' : '?shared=none'
  } catch {
    home.search = '?shared=failed'
  }
  return Response.redirect(home, 303)
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method === 'POST' && url.href === new URL('./share', self.registration.scope).href)
    e.respondWith(takeShare(e.request))
})
