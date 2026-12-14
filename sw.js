const scope = self.registration.scope
const prefix = `strength-offline:${scope}:`
const cacheName = `${prefix}3`
const assets = ["./", "./app.js", "./storage.js", "./labels.js", "./style.css", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png"]
  .map(path => new URL(path, scope).href)

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)))
})

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return
  const url = new URL(event.request.url)
  url.search = ""
  url.hash = ""
  if (event.request.mode === "navigate" && (url.href === scope || url.href === new URL("index.html", scope).href)) {
    event.respondWith(caches.open(cacheName).then(cache => cache.match(scope)))
  } else if (assets.includes(url.href)) {
    event.respondWith(caches.open(cacheName).then(cache => cache.match(url.href)))
  }
})
