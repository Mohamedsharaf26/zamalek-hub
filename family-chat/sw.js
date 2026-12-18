// يخزّن ملفات التطبيق للفتح السريع + يستقبل الإشعارات والتطبيق مقفول
importScripts("firebase-config.js");

const C = "family-v1";
const FILES = ["./", "index.html", "app.js", "firebase-config.js", "manifest.webmanifest", "icon.svg", "icon-192.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(C).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))));
  self.clients.claim();
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r;
  }).catch(() => caches.match(e.request)));
});

const cfg = self.FIREBASE_CONFIG;
if (cfg && cfg.apiKey && cfg.apiKey !== "REPLACE_ME") {
  importScripts(
    "https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js",
    "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js"
  );
  firebase.initializeApp(cfg);
  firebase.messaging().onBackgroundMessage(p => {
    const d = p.data || {};
    const alert = d.type === "alert";
    return self.registration.showNotification(d.title || "عيلتنا", {
      body: d.body || "رسالة جديدة",
      icon: "icon-192.png",
      badge: "icon-192.png",
      tag: alert ? "alert-" + Date.now() : d.cid,
      renotify: true,
      requireInteraction: alert,
      vibrate: alert ? [300, 100, 300, 100, 600] : [120],
      data: { cid: d.cid }
    });
  });
}

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const cid = e.notification.data?.cid || "";
  const url = new URL("./" + (cid ? "#" + cid : ""), self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url.startsWith(self.registration.scope)) { c.postMessage({ open: cid }); return c.focus(); }
    return clients.openWindow(url);
  }));
});
