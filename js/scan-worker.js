// Finds the board in a screenshot and reads it. Runs in a worker so the page stays responsive.
// In: { rgba: ArrayBuffer, width, height } → out: { ok, scan } or { ok: false, error }
import { recognizeGray } from '../vendor/fenshot/recognize.js';
import { rgbaToGray, extractTiles } from '../vendor/fenshot/tiles.js';
import { probsToPlacement, resolveOrientation } from '../vendor/fenshot/fen.js';
import { loadNet, readTiles } from './net.js';

const isWorker = typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope;
let net = null;

/**
 * → null if there's no board, else
 *   { rows (8 strings, row 0 = top of the picture, '.' = empty), sure (64 confidences, same order), reliable,
 *     whiteBelow, corners, lit: [indexes of highlighted squares], mover: 'w' | 'b' | null }
 */
export async function scanPixels(rgba, width, height, network) {
  const gray = rgbaToGray(rgba, width, height);
  const scan = await recognizeGray(gray, async (c) => probsToPlacement(readTiles(network, extractTiles(gray, c))));
  if (!scan) return null;
  const rows = scan.placement.split('/').map((r) => r.replace(/\d/g, (d) => '.'.repeat(Number(d))));
  const sure = [];
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) sure.push(scan.confidences[(7 - row) * 8 + col]);
  const lit = litSquares(rgba, width, height, scan.corners);
  // The side that just moved: its piece stands on one highlighted square and the other one is empty
  let mover = null;
  if (lit.length === 2) {
    const at = lit.map((i) => rows[i >> 3][i & 7]).filter((c) => c !== '.');
    if (at.length === 1) mover = at[0] === at[0].toUpperCase() ? 'w' : 'b';
  }
  return { rows, sure, reliable: scan.reliable && scan.plausible, whiteBelow: resolveOrientation(scan.placement).orientation === 'white', corners: scan.corners, lit, mover };
}

/** Squares whose background colour doesn't match the other squares of their shade (last move, selected piece). */
function litSquares(rgba, width, height, { x0, y0, x1, y1 }) {
  const w = (x1 - x0) / 8, h = (y1 - y0) / 8;
  // Pieces don't reach the upper right and lower left corners, and coordinates are printed in the other two.
  // Both must stand out: one alone can be the edge of the board or a wide piece.
  const spots = [[[0.94, 0.06], [0.88, 0.06], [0.94, 0.12], [0.9, 0.1], [0.85, 0.09]], [[0.06, 0.94], [0.12, 0.94], [0.06, 0.88], [0.1, 0.9], [0.09, 0.85]]];
  const at = (i, spot) => [0, 1, 2].map((c) => middle(spot.map(([fx, fy]) => {
    const x = Math.min(width - 1, Math.max(0, Math.round(x0 + ((i & 7) + fx) * w))), y = Math.min(height - 1, Math.max(0, Math.round(y0 + ((i >> 3) + fy) * h)));
    return rgba[(y * width + x) * 4 + c];
  })));
  const out = [];
  for (const shade of [0, 1]) {
    const mine = [...Array(64).keys()].filter((i) => ((i >> 3) + (i & 7)) % 2 === shade).map((i) => ({ i, c: spots.map((s) => at(i, s)) }));
    const usual = [0, 1, 2].map((k) => middle(mine.flatMap((m) => m.c.map((c) => c[k]))));
    for (const m of mine) if (m.c.every((c) => Math.hypot(...c.map((v, k) => v - usual[k])) > 30)) out.push(m.i);
  }
  return out.sort((a, b) => a - b);
}
const middle = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

if (isWorker) {
  self.onmessage = async (e) => {
    try {
      if (!net) { const r = await fetch(new URL('../vendor/fenshot/chess-tiles-v2.bin', import.meta.url)); if (!r.ok) throw new Error('The piece-reading file did not load.'); net = loadNet(await r.arrayBuffer()); }
      if (e.data.warm) return;
      const { rgba, width, height } = e.data;
      self.postMessage({ ok: true, scan: await scanPixels(new Uint8ClampedArray(rgba), width, height, net) });
    } catch (err) { self.postMessage({ ok: false, error: err.message }); }
  };
}
