/*
 * sw.js — service worker for FileSure.
 *
 * Keeps the app working offline and loads instantly on a repeat visit. The
 * strategy is "cache first, then fill from the network": a cached copy is served
 * the moment it exists, and every successful network response quietly updates
 * the cache for next time. This is a static site, so there is nothing to lose
 * from serving a slightly older copy.
 */
'use strict';

var CACHE = 'filesure-company-search-v1';
var ASSETS = [
  './',
  './index.html',
  './css/styles.css',
  './js/search.js',
  './js/app.js',
  './data/companies.js',
  './manifest.webmanifest',
  './icons/icon.svg'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(ASSETS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (k) {
          return k === CACHE ? null : caches.delete(k);
        }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; // let fonts/CDNs go straight to the network

  event.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
        return res;
      }).catch(function () {
        // Offline and not cached: for a page request, fall back to the app shell.
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
