// The settings screen for explanations written by Claude: what it costs, how to set it up, the monthly limit, and switching it off.
import { h } from './dom.js';
import { block, part } from './blocks.js';
import { claude } from './deck.js';
import { MODELS, testKey, troubleWords } from './ai-call.js';

const LIMITS = [1, 2, 5, 10];
const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
const money = (usd) => (usd > 0 && usd < 0.01 ? 'less than $0.01' : `$${usd.toFixed(2)}`);

export function aiScreen(app, { onBack }) {
  document.title = 'Explanations by Claude · Chess Coach';
  const again = () => aiScreen(app, { onBack });
  const button = (kind, text, onclick, props = {}) => h(`button.${kind}`, { type: 'button', onclick, ...props }, text);
  const pick = (name, items, now, choose) => h('div.choice', { role: 'group', 'aria-label': name }, items.map(([value, ...text]) => h('button', { type: 'button', 'aria-pressed': String(value === now), onclick: () => { choose(value); again(); } }, ...text)));
  const used = claude.used();
  const model = part('Which Claude', pick('Which Claude', Object.entries(MODELS).map(([k, m]) => [k, `${m.name}, about ${m.cents} ${m.cents === 1 ? 'cent' : 'cents'}`]), claude.model, (v) => { claude.model = v; }));
  const limit = part('Stop after this much each month', pick('Monthly limit', LIMITS.map((n) => [n, `$${n}`]), claude.limit, (v) => { claude.limit = v; }), h('p.soft', 'This counts what this app uses on this device.'));

  const note = h('p.soft', { role: 'status' });
  const input = h('input', { type: 'password', placeholder: 'sk-ant-…', 'aria-label': 'Your Claude API key', autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
  const save = async (e) => {
    e.preventDefault(); const key = input.value.trim();
    if (!/^sk-ant-\S{20,}$/.test(key)) { note.textContent = "That doesn't look like a Claude API key. It starts with sk-ant-."; return; }
    if (key.startsWith('sk-ant-admin')) { note.textContent = 'That is an Admin key, which can manage your account but not ask Claude. Make a normal API key.'; return; }
    note.textContent = 'Trying it. This costs nothing…'; claude.key = key;
    try { await testKey(); again(); } catch (x) { claude.key = null; note.textContent = troubleWords(x); }
  };

  app.replaceChildren(h('main.home.practice.ai-screen', h('div.check-top', h('h1', 'Explanations by Claude'), button('plain', 'Back', onBack)),
    h('p.lead', "Optional. A button in the coach asks Claude, Anthropic's AI, to explain in plain words how everything in a position fits together. The coach's own text stays, and stays free."),
    claude.key ? [
      block('best', 'It is on', {}, part(null, h('p', used.n ? `This month: ${used.n} ${used.n === 1 ? 'answer' : 'answers'}, about ${money(used.usd)}.` : 'Nothing used this month.'), h('p.soft', `Key ending in ${claude.key.slice(-4)}, kept on this device only.`)),
        model, limit, part(null, h('div.choices', button('plain', 'Remove the key', () => { claude.key = null; again(); })), h('p.soft', 'To make the key useless everywhere, delete it in the ', link('https://platform.claude.com/keys/api-keys', 'Claude Console'), ' too.'))),
    ] : [
      block('best', 'Set it up, about 5 minutes', {}, part(null, h('ol.steps',
        h('li', 'Open the ', link('https://platform.claude.com/', 'Claude Console'), ' and sign in, or make an account. It is separate from the Claude app, with its own bill.'),
        h('li', 'On its ', link('https://platform.claude.com/spending/billing', 'Billing'), ' page, add a small amount of credit, such as $5. Leave auto-reload off, and it stops when that is used up.'),
        h('li', 'On its ', link('https://platform.claude.com/keys/api-keys', 'API keys'), ' page, tap ', h('b', 'Create key'), '. If it first offers other ways to connect, choose ', h('b', 'Somewhere else'), '. Choose your own name as the linked account, and one workspace as the scope, not the organization. With an end date, a lost key stops working by itself.'),
        h('li', 'Copy the key and paste it here:')),
      h('form.name-form', { onsubmit: save }, h('div', input, h('button.primary', { type: 'submit' }, 'Save and try')), note))),
      block('none', 'What it costs', {}, part(null, h('p', `About ${MODELS.best.cents} cents for each explanation, or ${MODELS.cheap.cents} with the cheaper Claude. You pay only when you press the button, and an explanation you already have is kept.`)), model, limit),
    ],
    block('none', 'Good to know', {},
      part(null, h('p', "What is sent to Anthropic: the position and the coach's findings. No names, no screenshots. They may keep it for up to 30 days.")),
      part(null, h('p', 'Your key is a password for your credit. This app keeps it on this device and sends it only to Anthropic, but someone who gets into this device could read it. Keep the credit small, and never send the key to anyone.')),
      part(null, h('p', 'AI can make mistakes. Every piece, move and attack it names is compared with the board first, and an answer that does not fit is not shown. The wording around it can still be off.')))));
  scrollTo(0, 0);
}
