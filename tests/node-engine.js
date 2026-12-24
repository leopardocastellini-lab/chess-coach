import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Engine } from '../js/engine.js';
export function nodeEngine() {
  const p = spawn(process.execPath, [fileURLToPath(new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url))], { stdio: 'pipe' });
  const port = { send: (s) => p.stdin.write(s + '\n'), onLine: null, close: () => p.kill() };
  let buf = '';
  p.stdout.on('data', (d) => { buf += d; const ls = buf.split('\n'); buf = ls.pop(); ls.forEach((l) => port.onLine?.(l)); });
  return new Engine(port);
}
