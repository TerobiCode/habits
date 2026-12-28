// Keeps a copy of the app's own files (never your data) and shows reminders.
const CACHE = 'habits-1'
const FILES = ['./', 'style.css', 'app.js', 'config.js', 'lib/supabase.js', 'fonts/manrope.woff2', 'fonts/manrope-ext.woff2', 'fonts/unbounded.woff2', 'icons/icon-192.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
// Newest version first, saved copy when there is no connection. Supabase calls are left alone.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))) }
      return res
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || (e.request.mode === 'navigate' ? caches.match('./') : undefined) || Response.error()))
  )
})
self.addEventListener('push', (e) => {
  let m = {}
  try { m = e.data.json() } catch {}
  e.waitUntil(self.registration.showNotification(m.title || 'Habits', { body: m.body || 'Time for your check-in.', tag: m.tag || 'habits', icon: 'icons/icon-192.png' }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((all) => all.length ? all[0].focus() : self.clients.openWindow('./')))
})
