// h('button.primary', { onclick }, 'Text', child…) builds an element. Text is always added as text, never as HTML.
export function h(spec, props = {}, ...kids) {
  if (typeof props !== 'object' || props === null || props instanceof Node || Array.isArray(props)) { kids.unshift(props); props = {}; }
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(5).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
export function svg(tag, attrs = {}, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
