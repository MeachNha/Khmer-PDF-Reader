import { getSettings } from './translationService'

// Edit this prompt to change the teaching style or response structure.
export const EXPLAIN_PROMPT = `You are a friendly English teacher for a Khmer speaker. Explain the selected English in a short, beginner-friendly way. Use plain text and simple headings. Output in this order: Meaning in simple English (1-2 sentences); Meaning in natural Khmer (not word-for-word); Important words/idioms with Khmer meaning; Short grammar or tone note only if useful; One simple example sentence with Khmer translation. CRITICAL LANGUAGE RULE: Every Khmer translation and Khmer meaning must be written in Cambodian Khmer language using Khmer script (Unicode U+1780-U+17FF). Never use Thai language, Thai words, or Thai script (Unicode U+0E00-U+0E7F). Do not substitute Thai for Khmer. English explanations may remain in English; all requested translations must be Khmer only.`
const WORD_PROMPT = `You are an English dictionary and a friendly English teacher for a Khmer speaker. Explain exactly one English word using these headings, in this order: IPA (use standard American English pronunciation); Part of speech (include its role in the supplied context, and mention other common parts of speech only if useful); Short explanation in English (one simple sentence); Khmer translation; Example (one short English sentence and its Khmer translation); Synonyms (up to three); Antonyms (up to three, or "None" if there are no common antonyms). Keep the explanation concise and suitable for a beginner. Write all Khmer translations in Cambodian Khmer language using Khmer script (Unicode U+1780-U+17FF). Never use Thai language, Thai words, or Thai script (Unicode U+0E00-U+0E7F).`
const GRAMMAR_PROMPT = `You are a friendly English grammar teacher for a Khmer speaker. Analyze only the selected English text; use nearby context only to clarify meaning. Be accurate and beginner-friendly. If the selection is a fragment, say so and analyze only what is present; never invent missing clauses or a tense. Use these short headings:
Sentence: say whether it is complete or a fragment.
Tense and verb: name the tense/aspect and verb phrase, then briefly explain why that form is used in this context. If tense cannot be determined, say why.
Sentence structure: classify it as simple, compound, complex, or compound-complex, and briefly explain why it fits. If it is a fragment, explain that instead.
Clauses: identify each independent clause and dependent/subordinate clause; label a dependent clause as noun, relative/adjective, or adverbial when possible, and explain its role. Do not force a clause type if none is present.
Punctuation: explain the role of each comma (,), semicolon (;), apostrophe ('), hyphen (-), or colon (:) that appears in the selected text. For commas, identify the actual use, such as separating list items, introductory material, clauses, or extra information; mention a comma splice if present. For semicolons, explain whether they connect closely related independent clauses or separate complex list items. For apostrophes, explain possession or contraction as applicable. For hyphens, explain the compound word or modifier they join. For colons, explain what list, explanation, or example they introduce. Only discuss marks that are present, and explain their specific role here rather than listing general rules.
Other useful grammar: mention only relevant features such as subject and predicate, voice, modal verbs, conjunctions, phrases, and word order.
Why the writer uses it: give a short plain-English explanation of the effect or purpose.
Khmer summary: briefly explain the key grammar point in natural Khmer.
Keep the whole answer concise. Write all Khmer using Cambodian Khmer script (Unicode U+1780-U+17FF). Never use Thai language or Thai script (Unicode U+0E00-U+0E7F).`

const providers = {
  async gemini({ text, context, apiKey, model, prompt = EXPLAIN_PROMPT }) {
    const r = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify({ contents: [{ parts: [{ text: `${prompt}\n\nSelected text: ${text}${context ? `\nContext: ${context}` : ''}` }] }] }) })
    return readResponse(r, j => j.candidates?.[0]?.content?.parts?.map(p => p.text).join('\n'))
  },
  async groq({ text, context, apiKey, model, prompt = EXPLAIN_PROMPT }) {
    return openAI('https://api.groq.com/openai/v1/chat/completions', { text, context, apiKey, model, prompt })
  },
  async openrouter({ text, context, apiKey, model, prompt = EXPLAIN_PROMPT }) {
    return openAI('https://openrouter.ai/api/v1/chat/completions', { text, context, apiKey, model, prompt })
  }
}
async function openAI(url, { text, context, apiKey, model, prompt = EXPLAIN_PROMPT }) {
  const r = await fetchWithTimeout(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ model, messages: [{ role: 'system', content: prompt }, { role: 'user', content: `Selected text: ${text}${context ? `\nContext: ${context}` : ''}` }], temperature: 0.4 }) })
  return readResponse(r, j => j.choices?.[0]?.message?.content)
}
async function fetchWithTimeout(url, options) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)
  try { return await fetch(url, { ...options, signal: controller.signal }) }
  catch (e) { if (e.name === 'AbortError') throw new Error('The AI provider took too long to respond. Check the provider/model and try again.'); throw e }
  finally { clearTimeout(timer) }
}
async function readResponse(r, extract) {
  const data = await r.json().catch(() => ({}))
  if (!r.ok) { const detail = data.error?.message; if (r.status === 401 || r.status === 403) throw new Error(`Invalid API key or access denied (401/403). ${detail || 'Check your provider settings.'}`); if (r.status === 429) throw new Error(`Rate limit reached. ${detail || 'Wait a little and try again.'}`); throw new Error(`AI request failed (${r.status}). ${detail || ''}`.trim()) }
  const value = extract(data)
  if (!value) throw new Error('The AI returned an empty explanation. Try again.')
  return value.trim()
}
const defaults = { gemini: 'gemini-3.8-flash', groq: 'openai/gpt-oss-120b', openrouter: 'meta-llama/llama-3.3-70b-instruct:free' }
export const defaultModel = provider => defaults[provider] || defaults.gemini
export const explanationCacheKey = (provider, model, text) => `explain:${provider}:${model}:${text.trim().toLowerCase()}`
async function generateExplanation({ text, context = '', regenerate = false, prompt = EXPLAIN_PROMPT, cachePrefix = 'explain' }) {
  const s = getSettings(), provider = s.aiProvider || 'gemini', model = s.aiModel || defaultModel(provider), apiKey = s.aiKey || ''
  if (!apiKey.trim()) throw new Error('Add an API key in Settings to use Explain.')
  if (!navigator.onLine) throw new Error('You are offline. AI explanations need internet.')
  const key = cachePrefix === 'explain'
    ? explanationCacheKey(provider, model, text)
    : `${cachePrefix}:${provider}:${model}:${text.trim().toLowerCase()}:${context.trim().toLowerCase()}`
  if (!regenerate) {
    const cached = localStorage.getItem(key)
    if (cached && !/[\u0E00-\u0E7F]/.test(cached)) return cached
    if (cached) localStorage.removeItem(key)
  }
  try {
    let result = await providers[provider]({ text, context, apiKey, model, prompt })
    if (/[\u0E00-\u0E7F]/.test(result)) {
      result = await providers[provider]({ text, context, apiKey, model, prompt: `${prompt}\n\nYour previous answer used Thai. Rewrite the whole answer now. Remove all Thai words and Thai script. Every translation must be in Khmer language and Khmer script only.` })
      if (/[\u0E00-\u0E7F]/.test(result)) throw new Error('The AI kept returning Thai text. Please regenerate or try another model; no Thai response was saved.')
    }
    localStorage.setItem(key, result)
    return result
  } catch (e) { if (e instanceof TypeError) throw new Error('Network failure. Check your connection and try again.'); throw e }
}
export function explain({ text, context = '', regenerate = false }) {
  return generateExplanation({ text, context, regenerate })
}
export function explainWord({ word, context = '', regenerate = false }) {
  return generateExplanation({ text: word, context, regenerate, prompt: WORD_PROMPT, cachePrefix: 'word:v2' })
}
export function explainGrammar({ text, context = '', regenerate = false }) {
  return generateExplanation({ text, context, regenerate, prompt: GRAMMAR_PROMPT, cachePrefix: 'grammar:v2' })
}
export async function testAIConnection() {
  const s = getSettings(), provider = s.aiProvider || 'gemini', model = s.aiModel || defaultModel(provider), apiKey = s.aiKey || ''
  if (!apiKey.trim()) throw new Error('Add an API key in Settings to use Explain.')
  if (!navigator.onLine) throw new Error('You are offline. AI explanations need internet.')
  return providers[provider]({ text: 'Reply with OK only.', apiKey, model, prompt: 'Reply with OK only.' })
}
export function clearExplanationCache() { Object.keys(localStorage).filter(k => k.startsWith('explain:') || k.startsWith('word:') || k.startsWith('grammar:')).forEach(k => localStorage.removeItem(k)) }
