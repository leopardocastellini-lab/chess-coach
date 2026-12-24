// The building pieces of the coach's text. One block = one subject, with a coloured title bar; its parts are divided by lines.
import { h, svg } from './dom.js';

export const glyph = (kind) => svg('svg', { viewBox: '0 0 22 12', class: `glyph ${kind}`, 'aria-hidden': 'true' }, svg('path', { d: 'M1 4.4h11V.8L21 6l-9 5.2V7.6H1z' }));
/** kind: threat (red), best (green), alt (blue), trap (orange), played (grey), none (plain) */
export const block = (kind, title, { tag = null } = {}, ...parts) => h(`section.block.${kind}`, h('header', kind === 'none' ? null : glyph(kind), h('h3', title), tag), ...parts.flat().filter(Boolean));
/** One item inside a block, with a small label above it when there are several. */
export const part = (label, ...kids) => h('div.part', label ? h('p.label', label) : null, ...kids);
/** Reasons, under their own small heading. */
export const why = (texts, label = 'Why') => (texts.length ? h('div.why-list', label ? h('p.label', label) : null, texts.length > 1 ? h('ul', texts.map((t) => h('li', t))) : h('p', texts[0])) : null);
/** The moves that would follow, in a strip of their own. */
export const strip = (label, ...buttons) => h('div.strip', h('p.label', label), h('div', ...buttons));
