// Lets the app open without a signal. Fetches the newest version when online.
const CACHE = "budget-v2";
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(["./", "index.html", "icon.png", "config.js", "sync.js"]))));
self.addEventListener("fetch", e => {
  const host = new URL(e.request.url).hostname;
  // Only keep the app's own files and the Firebase code, never your data
  if (e.request.method !== "GET" || (host !== self.location.hostname && host !== "www.gstatic.com")) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
