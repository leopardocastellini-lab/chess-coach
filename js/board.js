// The chess board: draws a position, arrows and marks, and lets you move pieces by dragging or by clicking twice.
import { Chess } from '../vendor/chess.js';
const FILES = 'abcdefgh';
const NS = 'http://www.w3.org/2000/svg';
const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export class Board {
  constructor(el, { onMove }) {
    this.el = el; this.onMove = onMove; this.side = 'w'; this.fen = null; this.pieces = new Map(); this.selected = null; this.locked = false;
    el.classList.add('board');
    this.squares = new Map();
    const grid = document.createElement('div'); grid.className = 'squares';
    for (let i = 0; i < 64; i++) { const d = document.createElement('div'); grid.append(d); }
    this.grid = grid;
    this.layer = document.createElement('div'); this.layer.className = 'pieces';
    this.svg = document.createElementNS(NS, 'svg'); this.svg.setAttribute('viewBox', '0 0 8 8'); this.svg.setAttribute('class', 'overlay'); this.svg.setAttribute('aria-hidden', 'true');
    el.append(grid, this.layer, this.svg);
    this._label();
    el.addEventListener('pointerdown', (e) => this._down(e));
    el.addEventListener('pointermove', (e) => this._drag(e));
    el.addEventListener('pointerup', (e) => this._up(e));
    el.addEventListener('pointercancel', () => this._cancel());
  }

  _label() {
    this.squares.clear();
    [...this.grid.children].forEach((d, i) => {
      const col = i % 8, row = Math.floor(i / 8);
      const f = this.side === 'w' ? col : 7 - col, r = this.side === 'w' ? 7 - row : row;
      const sq = FILES[f] + (r + 1);
      d.className = (f + r) % 2 ? 'sq light' : 'sq dark';
      d.dataset.rank = col === 0 ? r + 1 : ''; d.dataset.file = row === 7 ? FILES[f] : '';
      this.squares.set(sq, d);
    });
  }

  _pos(sq) { const f = FILES.indexOf(sq[0]), r = Number(sq[1]) - 1; return this.side === 'w' ? [f, 7 - r] : [7 - f, r]; }
  _place(el, sq) { const [x, y] = this._pos(sq); el.style.transform = `translate(${x * 100}%, ${y * 100}%)`; }

  /** { fen, side, last: {from,to}, arrows: [{from,to,kind}], marks: [{square,kind}] } */
  show({ fen, side = this.side, last = null, arrows = [], marks = [] }) {
    if (side !== this.side) { this.side = side; this._label(); for (const [sq, p] of this.pieces) this._place(p.el, sq); }
    if (fen !== this.fen) { this._sync(fen); this.fen = fen; this._select(null); }
    for (const [sq, d] of this.squares) d.classList.toggle('last', Boolean(last && (sq === last.from || sq === last.to)));
    this._overlay(arrows, marks);
    const c = new Chess(fen);
    this.el.setAttribute('aria-label', `Chess board, ${c.turn() === 'w' ? 'White' : 'Black'} to move. ` + c.board().flat().filter(Boolean).map((p) => `${p.color === 'w' ? 'white' : 'black'} ${PIECE[p.type]} ${p.square}`).join(', '));
  }

  _sync(fen) {
    const want = new Map(new Chess(fen).board().flat().filter(Boolean).map((p) => [p.square, p.color + p.type.toUpperCase()]));
    const spare = [], moved = [];
    for (const [sq, p] of [...this.pieces]) if (want.get(sq) !== p.id) { spare.push({ sq, ...p }); this.pieces.delete(sq); }
    for (const [sq, id] of want) {
      if (this.pieces.has(sq)) continue;
      const k = spare.findIndex((s) => s.id === id);
      let el;
      if (k >= 0) { el = spare.splice(k, 1)[0].el; moved.push(el); }
      else { el = document.createElement('div'); el.className = 'piece'; el.style.backgroundImage = `url(vendor/pieces/${id}.svg)`; this.layer.append(el); }
      this._place(el, sq);
      this.pieces.set(sq, { id, el });
    }
    spare.forEach((s) => s.el.remove());
    // Slide a single move; for bigger jumps just show the position. The class always comes off again,
    // so a paused animation can never leave a piece standing between squares.
    for (const el of moved) el.classList.toggle('moving', moved.length <= 2);
    clearTimeout(this.slide);
    this.slide = setTimeout(() => { for (const p of this.pieces.values()) p.el.classList.remove('moving'); }, 200);
  }

  _overlay(arrows, marks) {
    this.svg.replaceChildren();
    const mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); this.svg.append(n); return n; };
    for (const m of marks) { const [x, y] = this._pos(m.square); mk('rect', { x: x + 0.045, y: y + 0.045, width: 0.91, height: 0.91, rx: 0.12, class: `mark ${m.kind}` }); }
    for (const a of arrows) {
      const [x1, y1] = this._pos(a.from).map((v) => v + 0.5), [x2, y2] = this._pos(a.to).map((v) => v + 0.5);
      const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
      const s = 0.3, tip = len - 0.12, neck = tip - 0.38, w = 0.085, hw = 0.23;
      const pt = (d, o) => `${(x1 + ux * d - uy * o).toFixed(3)},${(y1 + uy * d + ux * o).toFixed(3)}`;
      mk('polygon', { points: [pt(s, -w), pt(neck, -w), pt(neck, -hw), pt(tip, 0), pt(neck, hw), pt(neck, w), pt(s, w)].join(' '), class: `arrow ${a.kind}` });
    }
  }

  // ---- Moving pieces
  _at(e) {
    const r = this.el.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * 8), y = Math.floor(((e.clientY - r.top) / r.height) * 8);
    if (x < 0 || y < 0 || x > 7 || y > 7) return null;
    return this.side === 'w' ? FILES[x] + (8 - y) : FILES[7 - x] + (y + 1);
  }
  _select(sq) {
    this.selected = sq; this.targets = sq ? new Chess(this.fen).moves({ square: sq, verbose: true }) : [];
    for (const [s, d] of this.squares) {
      d.classList.toggle('picked', s === sq);
      const t = this.targets.find((m) => m.to === s);
      d.classList.toggle('target', Boolean(t && !t.captured)); d.classList.toggle('take', Boolean(t && t.captured));
    }
  }
  _down(e) {
    if (e.button || e.target.closest('.promo')) return;
    this.el.querySelector('.promo')?.remove();
    const sq = this._at(e); if (!sq) return;
    if (this.onTap) { this.onTap(sq); return; } // answering a question by pointing at a square
    if (this.locked) return;
    if (this.selected && this.targets.some((m) => m.to === sq)) { this._try(sq); return; }
    const p = this.pieces.get(sq);
    if (!p || p.id[0] !== this.fen.split(' ')[1]) { this._select(null); return; }
    e.preventDefault();
    this._select(sq);
    this.dragging = { sq, el: p.el, x: e.clientX, y: e.clientY, moved: false };
    this.el.setPointerCapture(e.pointerId);
  }
  _drag(e) {
    const d = this.dragging; if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.moved = true;
    const r = this.el.getBoundingClientRect(), s = r.width / 8;
    d.el.classList.add('held'); d.el.classList.remove('moving');
    d.el.style.transform = `translate(${e.clientX - r.left - s / 2}px, ${e.clientY - r.top - s / 2}px)`;
  }
  _up(e) {
    const d = this.dragging; if (!d) return; this.dragging = null;
    d.el.classList.remove('held');
    if (!d.moved) return;
    const to = this._at(e);
    if (to && this.targets.some((m) => m.to === to)) this._try(to); else { this._place(d.el, d.sq); this._select(null); }
  }
  _cancel() { const d = this.dragging; if (d) { d.el.classList.remove('held'); this._place(d.el, d.sq); } this.dragging = null; this._select(null); }
  _try(to) {
    const options = this.targets.filter((m) => m.to === to);
    const from = this.selected;
    if (options.length === 1) { this._select(null); this.onMove({ from, to }); return; }
    const box = document.createElement('div'); box.className = 'promo'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Choose the new piece');
    // The tap that brought the pawn here also ends on this menu. Only a new press may choose a piece.
    let pressed = false; box.addEventListener('pointerdown', () => { pressed = true; });
    const [x, y] = this._pos(to); box.style.left = `${Math.min(x, 4) * 12.5}%`; box.style.top = `${(y > 3 ? 6.9 : 0.1) * 12.5}%`;
    for (const t of ['q', 'r', 'b', 'n']) {
      const b = document.createElement('button'); b.type = 'button'; b.title = PIECE[t]; b.setAttribute('aria-label', PIECE[t]);
      b.style.backgroundImage = `url(vendor/pieces/${options[0].color}${t.toUpperCase()}.svg)`;
      b.onclick = (e) => { if (!pressed && e.detail !== 0) return; box.remove(); this._select(null); this.onMove({ from, to, promotion: t }); };
      box.append(b);
    }
    this._place(this.pieces.get(from).el, from);
    this.el.append(box); box.firstChild.focus();
  }
}
