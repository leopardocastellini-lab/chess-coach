// Keeps a complete copy of the app on the phone, so it opens fast and works without internet.
// The version and file list are written by tools/stamp.js. Run it after every change: node tools/stamp.js
const VERSION = '481c25821ef2';
const FILES = [ "./", "css/app.css", "data/puzzles.json", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/icon.png", "index.html", "js/ai-call.js", "js/ai-screen.js", "js/ai.js", "js/analyse.js", "js/blocks.js", "js/board.js", "js/check.js", "js/chesscom.js", "js/deck.js", "js/dom.js", "js/engine.js", "js/explain.js", "js/imports.js", "js/main.js", "js/net.js", "js/opponent.js", "js/pgn.js", "js/play.js", "js/practice.js", "js/rules.js", "js/scan-worker.js", "js/skills.js", "js/store.js", "manifest.webmanifest", "vendor/anthropic/anthropic.js", "vendor/chess.js", "vendor/fenshot/chess-tiles-v2.bin", "vendor/fenshot/detect.js", "vendor/fenshot/fen.js", "vendor/fenshot/recognize.js", "vendor/fenshot/tiles.js", "vendor/pieces/bB.svg", "vendor/pieces/bK.svg", "vendor/pieces/bN.svg", "vendor/pieces/bP.svg", "vendor/pieces/bQ.svg", "vendor/pieces/bR.svg", "vendor/pieces/wB.svg", "vendor/pieces/wK.svg", "vendor/pieces/wN.svg", "vendor/pieces/wP.svg", "vendor/pieces/wQ.svg", "vendor/pieces/wR.svg", "vendor/stockfish/stockfish-19-lite-single.js", "vendor/stockfish/stockfish-19-lite-single.wasm" ];

const CACHE = `chess-coach-${VERSION}`;
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('chess-coach-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => { if (e.data === 'use-now') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith((async () => (await (await caches.open(CACHE)).match(e.request, { ignoreSearch: true })) || fetch(e.request))());
});
