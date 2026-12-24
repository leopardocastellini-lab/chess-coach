// Runs fenshot's small piece-reading network in plain JavaScript (three 3×3 convolutions and two dense layers).
// The numbers in chess-tiles-v2.bin are the ones from fenshot's ONNX file; tests compare the results with onnxruntime's.
const SIZES = [['c1w', 32 * 9], ['c1b', 32], ['c2w', 64 * 32 * 9], ['c2b', 64], ['c3w', 64 * 64 * 9], ['c3b', 64], ['f1w', 256 * 1024], ['f1b', 256], ['f2w', 13 * 256], ['f2b', 13]];

export function loadNet(buffer) {
  const net = {}; let at = 0;
  for (const [name, n] of SIZES) { net[name] = new Float32Array(buffer, at, n); at += n * 4; }
  if (at !== buffer.byteLength) throw new Error('The piece-reading file is damaged.');
  return net;
}

/** 3×3 convolution with a border of zeros, then ReLU, then 2×2 max-pooling. */
function layer(input, inC, size, w, b, outC) {
  const P = size + 2, half = size / 2;
  const pad = new Float32Array(inC * P * P);
  for (let c = 0; c < inC; c++) for (let y = 0; y < size; y++) pad.set(input.subarray((c * size + y) * size, (c * size + y + 1) * size), (c * P + y + 1) * P + 1);
  const out = new Float32Array(outC * half * half), sum = new Float32Array(size * size);
  for (let o = 0; o < outC; o++) {
    sum.fill(b[o]);
    for (let c = 0; c < inC; c++) {
      const k = (o * inC + c) * 9;
      const k0 = w[k], k1 = w[k + 1], k2 = w[k + 2], k3 = w[k + 3], k4 = w[k + 4], k5 = w[k + 5], k6 = w[k + 6], k7 = w[k + 7], k8 = w[k + 8];
      for (let y = 0, s = 0; y < size; y++) {
        let a = (c * P + y) * P, d = a + P, e = d + P;
        for (let x = 0; x < size; x++, s++, a++, d++, e++) {
          sum[s] += k0 * pad[a] + k1 * pad[a + 1] + k2 * pad[a + 2] + k3 * pad[d] + k4 * pad[d + 1] + k5 * pad[d + 2] + k6 * pad[e] + k7 * pad[e + 1] + k8 * pad[e + 2];
        }
      }
    }
    for (let y = 0, t = o * half * half; y < half; y++) for (let x = 0; x < half; x++, t++) {
      const s = 2 * y * size + 2 * x;
      out[t] = Math.max(0, sum[s], sum[s + 1], sum[s + size], sum[s + size + 1]);
    }
  }
  return out;
}

function dense(input, w, b, outN) {
  const n = input.length, out = new Float32Array(outN);
  for (let o = 0; o < outN; o++) { let s = b[o]; const k = o * n; for (let i = 0; i < n; i++) s += w[k + i] * input[i]; out[o] = s; }
  return out;
}

/** tiles: 64 squares of 32×32 grey values → 64×13 probabilities (order '1KQRBNPkqrbnp', from a1 to h8). */
export function readTiles(net, tiles) {
  const probs = new Float32Array(64 * 13);
  for (let t = 0; t < 64; t++) {
    let x = tiles.subarray(t * 1024, (t + 1) * 1024);
    x = layer(x, 1, 32, net.c1w, net.c1b, 32);
    x = layer(x, 32, 16, net.c2w, net.c2b, 64);
    x = layer(x, 64, 8, net.c3w, net.c3b, 64);
    x = dense(x, net.f1w, net.f1b, 256).map((v) => (v > 0 ? v : 0));
    const z = dense(x, net.f2w, net.f2b, 13), top = Math.max(...z);
    let sum = 0; for (let i = 0; i < 13; i++) sum += Math.exp(z[i] - top);
    for (let i = 0; i < 13; i++) probs[t * 13 + i] = Math.exp(z[i] - top) / sum;
  }
  return probs;
}
