'use strict';
// Changer VERSION à chaque mise à jour de l'écran : les téléphones remplacent alors leur copie locale.
const VERSION = 'budget-12', FICHIERS = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icone-180.png', 'icone-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(VERSION).then(c => c.addAll(FICHIERS))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(n => n !== VERSION && n !== 'acces').map(n => caches.delete(n)))).then(() => self.clients.claim())));
// Réseau d'abord, copie locale si le téléphone est hors ligne
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(VERSION).then(x => x.put(e.request, c))); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
// La notification arrive sans contenu : le texte est demandé au moteur avec la clé personnelle
self.addEventListener('push', e => e.waitUntil((async () => {
  let m = {};
  try {
    const c = await (await (await caches.open('acces')).match('cle')).json(), stop = new AbortController();
    setTimeout(() => stop.abort(), 15000);
    m = await (await fetch('https://script.google.com/macros/s/' + c.s + '/exec', { method: 'POST', signal: stop.signal, body: JSON.stringify({ k: c.k, action: 'message' }) })).json();
  } catch (x) {}
  if (self.navigator.setAppBadge && m.nb != null) self.navigator.setAppBadge(m.nb).catch(() => {});
  await self.registration.showNotification(m.titre || 'Budget Famille', { body: m.corps || 'Il y a du nouveau dans vos factures.', icon: 'icone-192.png', tag: 'factures' });
})()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => l.length ? l[0].focus() : self.clients.openWindow('./')));
});
