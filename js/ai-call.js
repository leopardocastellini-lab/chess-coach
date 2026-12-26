// Asks Claude for an explanation, with the user's own API key, and keeps count of what it costs.
// Only what facts() writes is sent: the position and the coach's findings, no names. An answer that contradicts the board is asked for once more, then dropped.
import { SYSTEM, SCHEMA, facts, checkAnswer } from './ai.js';
import { claude } from './deck.js';

// Prices in dollars per million tokens, from platform.claude.com, December 2026
export const MODELS = {
  best: { id: 'claude-opus-5-6', name: 'Clearest', cents: 2, price: [4, 20] },
  cheap: { id: 'claude-sonnet-5-6', name: 'Cheaper', cents: 1, price: [2, 10] },
};
const priceOf = (id = '') => Object.values(MODELS).find((m) => id.startsWith(m.id))?.price || [5, 25]; // another model stepped in: count it high
const FALLBACK = 'server-side-fallback-2026-07-01';

/** Something went wrong in a way we can explain. kind: 'limit' | 'key' | 'rights' | 'credit' | 'offline' | 'busy' | 'refused' | 'unclear' | 'odd' */
export class AiTrouble extends Error { constructor(kind, detail = '') { super(kind); this.name = 'AiTrouble'; this.kind = kind; this.detail = detail; } }

let lib = null;
async function connect(options) {
  lib ||= import('../vendor/anthropic/anthropic.js').catch((e) => { lib = null; throw e; });
  let tools; try { tools = await lib; } catch { throw new AiTrouble('offline'); }
  return { ...tools, client: new tools.Anthropic({ apiKey: claude.key, dangerouslyAllowBrowser: true, timeout: 90_000, ...options }) };
}
/** Turns the library's errors into ours. */
function explainError(e, { Anthropic }) {
  if (e instanceof AiTrouble) return e;
  if (e instanceof Anthropic.AuthenticationError) return new AiTrouble('key');
  if (e instanceof Anthropic.PermissionDeniedError) return new AiTrouble('rights');
  if (e instanceof Anthropic.RateLimitError) return new AiTrouble('busy');
  if (e instanceof Anthropic.APIConnectionError) return new AiTrouble('offline');
  if (e instanceof Anthropic.APIError) return e.status === 402 ? new AiTrouble('credit') : e.status >= 500 ? new AiTrouble('busy') : new AiTrouble('odd', e.error?.error?.message || '');
  return new AiTrouble('unclear'); // the answer was cut short or had the wrong shape
}

/** What one response cost, in dollars. */
export function cost(message) {
  const one = (u, model) => { const [i, o] = priceOf(model); return ((u.input_tokens || 0) * i + (u.cache_creation_input_tokens || 0) * i * 1.25 + (u.cache_read_input_tokens || 0) * i * 0.1 + (u.output_tokens || 0) * o) / 1e6; };
  const u = message.usage || {}; return u.iterations?.length ? u.iterations.reduce((n, x) => n + one(x, x.model || message.model), 0) : one(u, message.model);
}

async function ask({ client, Anthropic, betaJSONSchemaOutputFormat }, content) {
  const body = { model: MODELS[claude.model].id, max_tokens: 6000, system: SYSTEM, messages: [{ role: 'user', content }], output_config: { effort: 'low', format: betaJSONSchemaOutputFormat(SCHEMA) } };
  let message;
  try { message = await client.beta.messages.parse({ ...body, fallbacks: 'default', betas: [FALLBACK] }); }
  catch (e) { if (!(e instanceof Anthropic.BadRequestError)) throw e; message = await client.beta.messages.parse(body); } // that extra is still in beta: try without it
  claude.spend(cost(message));
  if (message.stop_reason === 'refusal') throw new AiTrouble('refused');
  if (message.stop_reason !== 'end_turn' || !message.parsed_output) throw new AiTrouble('unclear');
  return message.parsed_output;
}

export const aiKey = (res) => `${res.you} ${res.fen} ${res.played?.move.uci || ''}`;
/** The explanation of an analysed position. Kept, so the same one is never paid for twice. → { happening, best, mistake, lesson, about: the move explained } */
export async function explainWithAi(res, options = {}) {
  const kept = claude.note(aiKey(res)); if (kept) return kept;
  if (claude.used().usd >= claude.limit) throw new AiTrouble('limit');
  const { sheet, known } = facts(res), tools = await connect(options);
  try {
    let answer = await ask(tools, sheet), wrong = checkAnswer(answer, known);
    if (wrong.length) {
      answer = await ask(tools, `${sheet}\n\nA first draft of your answer contradicted this sheet. Write all four parts again without these errors:\n${wrong.map((w) => `- ${w}`).join('\n')}`);
      wrong = checkAnswer(answer, known);
    }
    if (wrong.length) { console.warn('Explanation dropped:', wrong); throw new AiTrouble('wrong'); }
    answer = { ...answer, about: res.best.move.san }; // among equally good moves the engine may pick another favourite next time
    claude.keepNote(aiKey(res), answer);
    return answer;
  } catch (e) { throw explainError(e, tools); }
}
/** Tries a key without using any credit. */
export async function testKey(options = {}) {
  const tools = await connect(options);
  try { await tools.client.models.retrieve(MODELS[claude.model].id); } catch (e) { throw explainError(e, tools); }
}

export const troubleWords = ({ kind, detail }) => ({
  limit: `You've reached the monthly limit you set in this app ($${claude.limit}).`,
  key: "Claude didn't accept your key. It may have expired or been deleted.",
  rights: "Your key isn't allowed to do this. Make a new one for a workspace.",
  credit: 'Your Claude Console account has no credit left. You can add some on its Billing page. Some Claude plans include credit for this: look under Billing in the settings on claude.ai.',
  offline: "I couldn't reach Claude. Check your internet connection.",
  busy: 'Claude is busy, or your account has reached a limit. Try again in a minute.',
  refused: 'Claude declined to answer this one. The explanations below are still there.',
  wrong: "Claude's explanation didn't match the board, twice. I'm not showing it. The explanations below are checked.",
  unclear: "Claude's answer arrived incomplete. Try again.",
}[kind] || `Claude couldn't answer this request.${detail ? ` It said: "${detail}"` : ''}`);
